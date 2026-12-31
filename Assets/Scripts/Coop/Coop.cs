using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Threading;
using UnityEngine;

namespace Tropa {
  // ============================================================
  // Кооп «Тропы свинопаса» — порт src/game/multiplayer.ts + src/game/coop.ts
  // поверх транспорта electron-main.cjs (см. WsNet.cs).
  //
  // Транспорт оригинала: WebSocket-сервер на порту 25565 (модуль 'ws'),
  // хост подключается и сам к себе (ws://127.0.0.1), id игроков с 1.
  // Сообщения — JSON, по одному на ws-фрейм. Сервер-релей: join -> welcome+join,
  // s -> broadcast s (с id), всё остальное -> релей с m.from = id игрока,
  // при отключении -> leave. Порт и формат сохранены для совместимости с веб-версией.
  //
  // Сообщения коопа (coop.ts): welcome/join/leave/s (транспорт), cpoll/cready (лобби),
  // ccoop{seed} (старт коопа/поздний вход), cs (состояние хоста 10 Гц:
  // e=[id,x,z,yaw,hp,dead,aggro], p=[id,x,z,hp,safe,dead], l=открытые ящики,
  // s=обчистанные кассы, h=обновлённые дома), chit{eid,dmg} (удар гостя по врагу),
  // caction{k:loot|rob|drink|house} (действия гостей), cevent{k:...} (события мира).
  // Личные деньги/еда/патроны НЕ синхронизируются (v1.8.0); hostLoot — только
  // мировой флаг Opened, награду получает локально открыватель (Loot.OpenNear).
  //
  // Потоки: чтение сокетов в фоновых Thread, входящие — в ConcurrentQueue,
  // применение в главном потоке через Coop.Tick(). Отправка под lock (WsConn).
  // Гости рисуются чиби-NPC через NpcFactory.Make, имя — TextMesh над головой.
  //
  // Включение: аргументы командной строки
  //   --coop-host            поднять сервер 25565 и стать хостом
  //   --coop-join=IP[:порт]  подключиться гостем
  //   --coop-name=Имя        ник (до 12 символов, режется как в оригинале)
  // Coop.Init() зовётся ДО WorldGen.Build, чтобы гость успел применить seed из ccoop.
  // ============================================================
  public static class Coop {
    public const int Port = 25565; // MP_PORT из multiplayer.ts

    // --- сеть ---
    static WsServer server;
    static WsClient client;
    static bool coopStarted, active;
    /// Хост ли этот клиент (mpIsHost). Дублируется в Game.CoopHost.
    public static bool IsHost { get; private set; }
    /// Гость: локальная симуляция врагов/свиней отключена, их ведёт хост (cs).
    public static bool RemoteSim { get; private set; }
    /// Соединение с сервером живо.
    public static bool Connected { get; private set; }
    /// Последняя заметка инициализации (для меню).
    public static string LastNote { get { return initNote; } }

    struct NetEvt { public bool Srv; public int Conn; public bool Disc; public string Json; }
    static readonly ConcurrentQueue<NetEvt> netQ = new ConcurrentQueue<NetEvt>();

    // --- серверные клиенты (релей как в electron-main.cjs) ---
    class HostCli {
      public int Id; public string Name; public string Ver = "?";
      public bool HasState; public float X, Z, Yaw; public string Scene = "village";
    }
    static readonly Dictionary<int, HostCli> cli = new Dictionary<int, HostCli>();
    static readonly object cliLock = new object();

    // --- аватары игроков (multiplayer.ts: remotes) ---
    class Remote { public int Id; public string Name; public GameObject Go; public float Tx, Tz, Tyaw, CurYaw; }
    static readonly Dictionary<int, Remote> remotes = new Dictionary<int, Remote>();

    // --- кооп-состояние ---
    static readonly HashSet<int> readySet = new HashSet<int>(); // cready в лобби (для совместимости)
    static bool ended;        // win/lose разосланы
    static bool seedApplied;  // ccoop получен (гость) / свой сид (хост)
    static float sendT, csT;  // таймеры 10 Гц (s и cs)
    // сообщения, накопленные в Init (HUD ещё не построен — показываем в первом Tick)
    static string initNote; static string initNoteColor = "#ff8a8a";

    // --- детект локальных событий (удары, ящики, кассы, свиньи) ---
    static readonly Dictionary<int, float> prevHp = new Dictionary<int, float>();
    static readonly Dictionary<int, bool> prevDead = new Dictionary<int, bool>();
    static readonly HashSet<int> prevOpened = new HashSet<int>();
    static readonly HashSet<int> prevRobbed = new HashSet<int>();
    static readonly HashSet<int> prevSafe = new HashSet<int>();
    static readonly HashSet<int> pigDead = new HashSet<int>();
    static readonly float[] pigHp = new float[Pigs.Total];

    // ------------------------------------------------------------
    // Запуск: аргументы -> сервер/клиент -> welcome (+ccoop с сидом у гостя).
    // ------------------------------------------------------------
    public static void Init() {
      string name = "Свинопас", join = null;
      bool host = false;
      foreach (var a in Environment.GetCommandLineArgs()) {
        if (a == "--coop-host") host = true;
        else if (a.StartsWith("--coop-join=")) join = a.Substring("--coop-join=".Length);
        else if (a.StartsWith("--coop-name=")) name = a.Substring("--coop-name=".Length);
      }
      InitWith(name, host, join);
    }

    /// Запуск коопа из меню (или из аргументов через Init). Блокирует поток до
    /// welcome (+ ccoop с сидом у гостя), максимум 5 с.
    public static void InitWith(string name, bool host, string join) {
      if (coopStarted || active || Connected) return; // кооп уже включён
      if (!host && string.IsNullOrEmpty(join)) return; // соло: кооп не включаем
      coopStarted = true;
      for (int i = 0; i < pigHp.Length; i++) pigHp[i] = 40f;

      int port = Port;
      if (join != null) {
        int ci = join.IndexOf(':');
        if (ci > 0) { int.TryParse(join.Substring(ci + 1), out port); join = join.Substring(0, ci); }
      }
      active = true;

      if (host) {
        IsHost = true; Game.CoopHost = true; seedApplied = true;
        server = new WsServer();
        server.OnMessage = (c, raw) => netQ.Enqueue(new NetEvt { Srv = true, Conn = c.Id, Json = raw });
        server.OnDisconnect = id => netQ.Enqueue(new NetEvt { Srv = true, Conn = id, Disc = true });
        if (!server.Start(port)) {
          initNote = "Не удалось занять порт " + port + " — кооп выключен";
          active = false; return;
        }
      }

      // свой клиент — как в оригинале: хост коннектится и сам к себе (127.0.0.1)
      client = new WsClient();
      client.OnMessage = raw => netQ.Enqueue(new NetEvt { Json = raw });
      client.OnClose = () => netQ.Enqueue(new NetEvt { Disc = true });
      try { client.Connect(IsHost ? "127.0.0.1" : join, port); }
      catch (Exception ex) {
        initNote = "Нет связи с сервером: " + ex.Message;
        active = false; IsHost = false; Game.CoopHost = false;
        if (server != null) { server.Stop(); server = null; }
        return;
      }
      Connected = true;
      RemoteSim = !IsHost;
      client.Send(MsgJoin(name));

      // Синхронно ждём welcome (+ ccoop с сидом у гостя) до постройки мира.
      // Точный смысл оригинала: welcome задаёт MyId, ccoop задаёт WorldSeed.
      var sw = Stopwatch.StartNew();
      bool gotWelcome = IsHost;
      while (sw.ElapsedMilliseconds < 5000L && !(gotWelcome && (seedApplied || sw.ElapsedMilliseconds > 1500L))) {
        while (netQ.TryDequeue(out var ev)) {
          if (ev.Disc) { if (ev.Srv) ServerOnEvent(ev); else HandleClientDisc(); }
          else if (ev.Srv) ServerOnEvent(ev);
          else gotWelcome |= ClientOnJson(ev.Json);
        }
        Thread.Sleep(10);
      }
      if (!seedApplied && !IsHost) {
        initNote = "Хост ещё не в коопе — мир строится по локальному сиду";
        initNoteColor = "#cfc4b0";
      }
    }

    // ------------------------------------------------------------
    // Главный цикл (зовётся из Game.Update каждый кадр, главный поток).
    // ------------------------------------------------------------
    public static void Tick(float dt) {
      if (!active) return;
      if (initNote != null) { Hud.Float(initNote, initNoteColor); initNote = null; }

      // 1) входящие: серверные события (релей) и клиентские сообщения
      while (netQ.TryDequeue(out var ev)) {
        if (ev.Disc) { if (ev.Srv) ServerOnEvent(ev); else HandleClientDisc(); }
        else if (ev.Srv) ServerOnEvent(ev);
        else ClientOnJson(ev.Json);
      }
      if (!Connected) return;

      // 2) плавное движение аватаров (updateMultiplayer)
      UpdateRemotes(dt);

      // 3) локальные события: удары (chit/kill), ящики (loot), кассы (rob), свиньи (pigsafe)
      DetectLocal();

      // 4) хост: победа/поражение + рассылка cs 10 Гц
      HostTick(dt);

      // 5) своё состояние s 10 Гц (updateMultiplayer)
      SendState(dt);
    }

    // ------------------------------------------------------------
    // Серверная логика (порты из electron-main.cjs; работает на хосте).
    // ------------------------------------------------------------
    static void ServerOnEvent(NetEvt ev) {
      if (ev.Disc) {
        lock (cliLock) cli.Remove(ev.Conn);
        server.Broadcast("{\"t\":\"leave\",\"id\":" + ev.Conn + "}", -1);
        return;
      }
      object o;
      try { o = CoopJson.Parse(ev.Json); } catch { return; }
      var m = o as Dictionary<string, object>;
      if (m == null) return;
      string t = AsStr(m, "t");

      HostCli me;
      lock (cliLock) {
        if (!cli.TryGetValue(ev.Conn, out me)) {
          me = new HostCli { Id = ev.Conn, Name = "Игрок " + ev.Conn };
          cli[ev.Conn] = me;
        }
      }

      if (t == "join") {
        me.Name = Cut(AsStr(m, "name", me.Name), 12);
        me.Ver = AsStr(m, "ver", me.Ver);
        // welcome: только этому клиенту, игроки с известным состоянием (не сам)
        var sb = new StringBuilder("{\"t\":\"welcome\",\"id\":").Append(me.Id).Append(",\"players\":[");
        bool first = true;
        lock (cliLock) {
          foreach (var c in cli.Values) {
            if (c.Id == me.Id || !c.HasState) continue;
            if (!first) sb.Append(',');
            first = false;
            sb.Append("{\"id\":").Append(c.Id)
              .Append(",\"name\":").Append(JStr(c.Name))
              .Append(",\"ver\":").Append(JStr(c.Ver))
              .Append(",\"x\":").Append(F2(c.X)).Append(",\"z\":").Append(F2(c.Z))
              .Append(",\"yaw\":").Append(F2(c.Yaw))
              .Append(",\"scene\":").Append(JStr(c.Scene)).Append('}');
          }
        }
        sb.Append("]}");
        server.SendTo(ev.Conn, sb.ToString());
        server.Broadcast("{\"t\":\"join\",\"id\":" + me.Id +
          ",\"name\":" + JStr(me.Name) + ",\"ver\":" + JStr(me.Ver) + "}", ev.Conn);
        return;
      }
      if (t == "s") {
        me.HasState = true;
        me.X = AsF(m, "x"); me.Z = AsF(m, "z"); me.Yaw = AsF(m, "yaw");
        me.Scene = AsStr(m, "scene", "village");
        server.Broadcast("{\"t\":\"s\",\"id\":" + me.Id +
          ",\"x\":" + F2(me.X) + ",\"z\":" + F2(me.Z) +
          ",\"yaw\":" + F2(me.Yaw) + ",\"scene\":" + JStr(me.Scene) + "}", ev.Conn);
        return;
      }
      // всё остальное (кооп и прочее) — релей с from-штампом, кроме отправителя
      if (ev.Json.Length > 1 && ev.Json[0] == '{')
        server.Broadcast("{\"from\":" + ev.Conn + "," + ev.Json.Substring(1), ev.Conn);
    }

    // ------------------------------------------------------------
    // Клиентская логика (multiplayer.ts handleMessage + coop.ts coopNetHook).
    // ------------------------------------------------------------
    static bool ClientOnJson(string raw) {
      object o;
      try { o = CoopJson.Parse(raw); } catch { return false; }
      var m = o as Dictionary<string, object>;
      if (m == null) return false;
      string t = AsStr(m, "t");

      if (t == "welcome") {
        Game.MyId = AsI(m, "id");
        if (m.TryGetValue("players", out var po) && po is List<object> ps) {
          foreach (var row in ps) {
            var p = row as Dictionary<string, object>;
            if (p == null) continue;
            var r = AddRemote(AsI(p, "id"), AsStr(p, "name", "Игрок"));
            if (r != null) { r.Tx = AsF(p, "x"); r.Tz = AsF(p, "z"); r.Tyaw = AsF(p, "yaw"); }
          }
        }
        return true;
      }
      if (t == "join") {
        AddRemote(AsI(m, "id"), AsStr(m, "name", "Игрок"));
        if (IsHost) SendRaw(MsgCcoop()); // поздний вход: хост сразу даёт сид мира
        return false;
      }
      if (t == "leave") { RemoveRemote(AsI(m, "id")); return false; }
      if (t == "s") {
        var r = RemoteById(AsI(m, "id"));
        if (r != null) { r.Tx = AsF(m, "x"); r.Tz = AsF(m, "z"); r.Tyaw = AsF(m, "yaw"); }
        return false;
      }
      // ---- дальше кооп-хук (coopNetHook) ----
      if (t == "ccoop") {
        if (seedApplied) return false; // мир уже построен — как в оригинале (if built return)
        seedApplied = true;
        Game.WorldSeed = AsI(m, "seed");
        return false;
      }
      if (t == "cpoll") return false;    // лобби нет: мир у Unity-версии строится сразу
      if (t == "cready") { if (IsHost) readySet.Add(AsI(m, "from")); return false; }
      if (t == "cs") { if (!IsHost) ApplyHostState(m); return false; }
      if (t == "chit") { if (IsHost) ApplyHit(AsI(m, "eid"), AsF(m, "dmg"), AsI(m, "from")); return false; }
      if (t == "caction") { if (IsHost) HostAction(AsI(m, "from"), m); return false; }
      if (t == "cevent") { ApplyEvent(m); return false; }
      return false;
    }

    static void HandleClientDisc() {
      if (!Connected) return;
      Connected = false;
      foreach (var r in remotes.Values) if (r.Go != null) UnityUtil.Destroy(r.Go);
      remotes.Clear();
      Hud.Float("Соединение потеряно", "#ff8a8a");
    }

    // ------------------------------------------------------------
    // Аватары (multiplayer.ts: addRemote/removeRemote/updateMultiplayer).
    // ------------------------------------------------------------
    static Remote AddRemote(int id, string name) {
      if (remotes.TryGetValue(id, out var exist)) { exist.Name = name; return exist; }
      // палитра курток JACKETS как в оригинале; цвет и кепка — случайные
      var jacket = new Color32[] {
        new Color32(0x5a, 0x4a, 0x6a, 0xff), new Color32(0x4a, 0x5a, 0x3a, 0xff),
        new Color32(0x6a, 0x4a, 0x3a, 0xff), new Color32(0x3a, 0x4a, 0x5a, 0xff),
        new Color32(0x7a, 0x5a, 0x4a, 0xff), new Color32(0x8a, 0x4a, 0x4a, 0xff)
      }[UnityEngine.Random.Range(0, 6)];
      var g = NpcFactory.Make(jacket, new Color32(0x2b, 0x2b, 0x2b, 0xff),
        new Color32(0xe0, 0xb4, 0x8a, 0xff), false, UnityEngine.Random.value < 0.4f ? 1 : 0);
      // табличка с ником над головой (аналог nameTag-спрайта)
      var tag = new GameObject("~nameTag");
      tag.transform.SetParent(g.transform, false);
      tag.transform.localPosition = new Vector3(0, 2.1f, 0);
      var mr = tag.AddComponent<MeshRenderer>();
      var tm = tag.AddComponent<TextMesh>();
      tm.text = name;
      tm.fontSize = 64;
      tm.characterSize = 0.075f;
      tm.anchor = TextAnchor.MiddleCenter;
      tm.color = new Color32(0xff, 0xd9, 0x7a, 0xff);
      var font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
      if (font != null) { tm.font = font; mr.sharedMaterial = font.material; }
      var r = new Remote { Id = id, Name = name, Go = g };
      remotes[id] = r;
      return r;
    }

    static void RemoveRemote(int id) {
      if (!remotes.TryGetValue(id, out var r)) return;
      if (r.Go != null) UnityUtil.Destroy(r.Go);
      remotes.Remove(id);
    }

    static Remote RemoteById(int id) { remotes.TryGetValue(id, out var r); return r; }

    static void UpdateRemotes(float dt) {
      foreach (var r in remotes.Values) {
        if (r.Go == null) continue;
        var tr = r.Go.transform;
        float dx = r.Tx - tr.position.x, dz = r.Tz - tr.position.z;
        float d = Mathf.Sqrt(dx * dx + dz * dz);
        if (d > 0.02f) {
          float k = Mathf.Min(1f, 10f * dt);
          tr.position += new Vector3(dx * k, 0, dz * k);
          float dy = r.Tyaw - r.CurYaw;
          while (dy > Mathf.PI) dy -= Mathf.PI * 2f;
          while (dy < -Mathf.PI) dy += Mathf.PI * 2f;
          r.CurYaw += dy * k;
          tr.position = new Vector3(tr.position.x, Mathf.Abs(Mathf.Sin(Time.time * 8f)) * 0.045f, tr.position.z);
          tr.rotation = Quaternion.Euler(0, r.CurYaw * Mathf.Rad2Deg, 0);
        } else {
          tr.position = new Vector3(tr.position.x, 0, tr.position.z);
        }
      }
    }

    // ------------------------------------------------------------
    // Детект локальных событий — аналог мест оригинала, где шлются
    // chit/caction/cevent (coopAttack, coopTakeLoot, coopRob, updatePigsHost).
    // Unity-версия шлёт их не из Player.Attack, а по дельтам состояния:
    // существующие файлы (Player/Enemy/Loot/Shops) не меняются.
    // ------------------------------------------------------------
    static void DetectLocal() {
      // удары/убийства врагов: гость шлёт chit{eid,dmg}, хост шлёт cevent kill
      foreach (var e in Enemy.All) {
        bool had = prevHp.TryGetValue(e.Id, out float php);
        bool wasDead = had && prevDead.TryGetValue(e.Id, out bool wd) && wd;
        if (had && !wasDead) {
          if (e.Dead) {
            if (IsHost)
              SendCevent("\"k\":\"kill\",\"eid\":" + e.Id + ",\"who\":" + Game.MyId +
                ",\"bounty\":" + (e.Type == Enemy.Kind.CivF ? 0 : 10 + UnityEngine.Random.Range(0, 20)));
            else
              SendRaw(MsgChit(e.Id, php)); // весь остаток hp — добивание
          } else if (!IsHost && php - e.Hp > 0.001f) {
            SendRaw(MsgChit(e.Id, php - e.Hp));
          }
        }
        prevHp[e.Id] = e.Hp;
        prevDead[e.Id] = e.Dead;
      }

      // ящики: хост -> cevent loot, гость -> caction loot (награду каждый получил локально в OpenNear)
      for (int i = 0; i < Loot.All.Count; i++) {
        var c = Loot.All[i];
        if (!c.Opened || prevOpened.Contains(c.Id)) continue;
        prevOpened.Add(c.Id);
        if (IsHost) HostLoot(c.Id);
        else SendRaw("{\"t\":\"caction\",\"k\":\"loot\",\"lid\":" + c.Id + "}");
      }

      // кассы: хост -> cevent rob, гость -> caction rob
      foreach (var s in Shops.All) {
        if (!s.Robbed || prevRobbed.Contains(s.Id)) continue;
        prevRobbed.Add(s.Id);
        if (IsHost) {
          // локальные эффекты уже в Shops.Rob, включая стаю волков
          SendCevent("\"k\":\"rob\",\"sid\":" + s.Id + ",\"who\":" + Game.MyId);
        } else {
          SendRaw("{\"t\":\"caction\",\"k\":\"rob\",\"sid\":" + s.Id + "}");
        }
      }

      // свиньи в загоне: pigsafe шлёт хост (updatePigsHost)
      if (IsHost) {
        foreach (var p in Pigs.List) {
          if (!p.Safe || prevSafe.Contains(p.Id)) continue;
          prevSafe.Add(p.Id);
          SendCevent("\"k\":\"pigsafe\",\"id\":" + p.Id);
        }
      }
    }

    // ------------------------------------------------------------
    // Хост: победа/поражение + cs 10 Гц (coopUpdateHost).
    // ------------------------------------------------------------
    static void HostTick(float dt) {
      if (!IsHost) return;
      if (!ended) {
        int alive = 0, safe = 0;
        foreach (var p in Pigs.List) {
          if (pigDead.Contains(p.Id)) continue;
          alive++;
          if (p.Safe) safe++;
        }
        bool allSpawned = Pigs.List.Count >= Pigs.Total;
        if (allSpawned && alive > 0 && safe == alive) {
          ended = true;
          SendCevent("\"k\":\"win\"");
          ApplyEventJson("{\"t\":\"cevent\",\"k\":\"win\"}");
        } else if (allSpawned && alive == 0) {
          ended = true;
          SendCevent("\"k\":\"lose\"");
          ApplyEventJson("{\"t\":\"cevent\",\"k\":\"lose\"}");
        }
      }
      csT -= dt;
      if (csT > 0) return;
      csT = 0.1f;
      var sb = new StringBuilder(2048);
      sb.Append("{\"t\":\"cs\",\"e\":[");
      bool first = true;
      foreach (var e in Enemy.All) {
        if (!first) sb.Append(',');
        first = false;
        sb.Append('[').Append(e.Id)
          .Append(',').Append(F1(e.X)).Append(',').Append(F1(e.Z)).Append(',').Append(F2(e.Yaw))
          .Append(',').Append(F1(e.Hp))
          .Append(',').Append(e.Dead ? 1 : 0)
          .Append(',').Append(e.Aggro ? 1 : 0).Append(']');
      }
      sb.Append("],\"p\":[");
      first = true;
      for (int i = 0; i < Pigs.List.Count; i++) {
        var p = Pigs.List[i];
        float hp = p.Id < pigHp.Length ? pigHp[p.Id] : 40f;
        if (!first) sb.Append(',');
        first = false;
        sb.Append('[').Append(p.Id)
          .Append(',').Append(F1(p.X)).Append(',').Append(F1(p.Z))
          .Append(',').Append(F1(hp))
          .Append(',').Append(p.Safe ? 1 : 0)
          .Append(',').Append(pigDead.Contains(p.Id) ? 1 : 0).Append(']');
      }
      sb.Append("],\"l\":[");
      first = true;
      for (int i = 0; i < Loot.All.Count; i++)
        if (Loot.All[i].Opened) { if (!first) sb.Append(','); first = false; sb.Append(Loot.All[i].Id); }
      sb.Append("],\"s\":[");
      first = true;
      foreach (var s in Shops.All)
        if (s.Robbed) { if (!first) sb.Append(','); first = false; sb.Append(s.Id); }
      sb.Append("],\"h\":[]}"); // ремонта домов в Unity-мире нет
      SendRaw(sb.ToString());
    }

    static void SendState(float dt) {
      sendT -= dt;
      if (sendT > 0) return;
      sendT = 0.1f;
      SendRaw("{\"t\":\"s\",\"x\":" + F2(Player.X) + ",\"z\":" + F2(Player.Z) +
        ",\"yaw\":" + F2(Player.Yaw) + ",\"scene\":\"coop\"}");
    }

    // ------------------------------------------------------------
    // Хост: применение удара гостя (applyHit).
    // ------------------------------------------------------------
    static void ApplyHit(int eid, float dmg, int from) {
      var e = EnemyById(eid);
      if (e == null || e.Dead) return;
      e.Hp -= dmg;
      prevHp[e.Id] = e.Hp;
      if (e.Hp <= 0) {
        e.Dead = true;
        e.G.SetActive(false);
        prevDead[e.Id] = true;
        SendCevent("\"k\":\"kill\",\"eid\":" + e.Id + ",\"who\":" + from +
          ",\"bounty\":" + (e.Type == Enemy.Kind.CivF ? 0 : 10 + UnityEngine.Random.Range(0, 20)));
      }
    }

    // ------------------------------------------------------------
    // Хост: применение действий гостей (hostAction).
    // ------------------------------------------------------------
    static void HostAction(int from, Dictionary<string, object> m) {
      string k = AsStr(m, "k");
      if (k == "loot") {
        HostLoot(AsI(m, "lid"));
      } else if (k == "rob") {
        int sid = AsI(m, "sid");
        var s = ShopById(sid);
        if (s == null || s.Robbed) return;
        Shops.MarkRobbed(sid);
        prevRobbed.Add(sid);
        Transform parent = Streaming.DynRoot != null ? Streaming.DynRoot : (Game.I != null ? Game.I.transform : null);
        Wolf.SpawnPack(parent, s.X, s.Z + 6f, 2, s.Chunk);
        SendCevent("\"k\":\"rob\",\"sid\":" + sid + ",\"who\":" + from);
      }
      // 'drink' (базы отдыха) и 'house' (ремонт домов): в Unity-мире этих объектов нет —
      // синхронизировать нечего (см. комментарий в ответе).
    }

    /// hostLoot: только мировой флаг Opened; награда — у открывателя локально.
    static void HostLoot(int lid) {
      if (lid < 0) return;
      var c = Loot.ById(lid);
      if (c != null && c.Opened) return;
      MarkLooted(lid);
      prevOpened.Add(lid);
      var raw = "{\"t\":\"cevent\",\"k\":\"loot\",\"lid\":" + lid + ",\"who\":" + Game.MyId + "}";
      SendRaw(raw);
      ApplyEventJson(raw); // как в оригинале: хост применяет к себе
    }

    // ------------------------------------------------------------
    // Гость: применение состояния хоста (applyHostState).
    // ------------------------------------------------------------
    static void ApplyHostState(Dictionary<string, object> m) {
      // деньги/еда/патроны личные — хост их не рассылает (v1.8.0)
      if (m.TryGetValue("e", out var o) && o is List<object> es) {
        foreach (var row in es) {
          var a = row as List<object>;
          if (a == null || a.Count < 7) continue;
          var e = EnemyById(AsI(a[0]));
          if (e == null) continue;
          e.Aggro = AsI(a[6]) == 1; // агр врага передаётся в cs
          if (AsI(a[5]) == 1 && !e.Dead) { e.Dead = true; e.G.SetActive(false); }
          if (!e.Dead) {
            // локально убитые мной враги не воскрешаем: ждём dead=1 от хоста
            e.Hp = AsF(a[4]);
            e.X = AsF(a[1]); e.Z = AsF(a[2]); e.Yaw = AsF(a[3]);
            e.G.transform.position = new Vector3(e.X, 0f, e.Z);
            e.G.transform.rotation = Quaternion.Euler(0, e.Yaw, 0);
          }
          prevHp[e.Id] = e.Hp;
          prevDead[e.Id] = e.Dead;
        }
      }
      if (m.TryGetValue("p", out o) && o is List<object> ps) {
        foreach (var row in ps) {
          var a = row as List<object>;
          if (a == null || a.Count < 6) continue;
          int id = AsI(a[0]);
          var p = Pigs.ById(id);
          if (p == null) continue; // свинья ещё не загружена у гостя — повторится в следующем cs
          if (id < pigHp.Length) pigHp[id] = AsF(a[3]);
          p.Safe = AsI(a[4]) == 1;
          if (AsI(a[5]) == 1 && pigDead.Add(id) && p.Go != null) p.Go.SetActive(false);
          if (!pigDead.Contains(id) && p.Go != null) {
            p.X = AsF(a[1]); p.Z = AsF(a[2]);
            p.Go.transform.position = new Vector3(p.X, Mathf.Abs(Mathf.Sin(Time.time * 12f + id)) * 0.06f, p.Z);
          }
          prevSafe.Add(id); // свиней гостя двигает хост
        }
      }
      if (m.TryGetValue("l", out o) && o is List<object> ls)
        foreach (var x in ls) { int id = AsI(x); MarkLooted(id); prevOpened.Add(id); }
      if (m.TryGetValue("s", out o) && o is List<object> ss)
        foreach (var x in ss) { int id = AsI(x); Shops.MarkRobbed(id); prevRobbed.Add(id); }
      // h (обновлённые дома): в Unity-мире ремонта нет
    }

    // ------------------------------------------------------------
    // События мира (applyEvent).
    // ------------------------------------------------------------
    static void ApplyEvent(Dictionary<string, object> m) {
      string k = AsStr(m, "k");
      bool mine = AsI(m, "who", -1) == Game.MyId;
      if (k == "rob") {
        int sid = AsI(m, "sid");
        Shops.MarkRobbed(sid);
        prevRobbed.Add(sid);
        // деньги/еда/патроны актор уже получил локально — остальным только эффекты
        if (!mine) { Hud.Float("Касса ограблена!", "#ff9a6a"); Sfx.Alarm(); Sfx.Coin(); }
      } else if (k == "drink") {
        // базы отдыха в Unity-мире отсутствуют — зарядов нет
      } else if (k == "house") {
        if (!mine) Hud.Float("Дом обновлён! Здесь можно отогреться", "#9ad89a");
      } else if (k == "give") {
        if (mine) {
          int i = WeaponIndex(AsStr(m, "w"));
          if (i >= 0) Hud.Float("Найдено оружие: " + Player.WeaponNames[i] + " (клавиша " + (i + 1) + ")", "#ffd97a");
        }
      } else if (k == "giveitem") {
        if (mine) {
          string item = AsStr(m, "item");
          int n = AsI(m, "n");
          AddItem(item, n);
          Hud.Float("+" + n + " " + RuItem(item), "#ffd97a");
          Sfx.Select();
        }
      } else if (k == "loot") {
        MarkLooted(AsI(m, "lid"));
        if (!mine) Hud.Float("Ящик открыт", "#cfc4b0");
      } else if (k == "kill") {
        // деньги уже начислены убийце локально (Enemy.Hurt) — событие только уведомляет
        Hud.Float("Враг повержен!", "#ffd97a");
      } else if (k == "pig") {
        int id = AsI(m, "id");
        if (id >= 0 && id < pigHp.Length) pigHp[id] = AsF(m, "hp");
      } else if (k == "pigdead") {
        int id = AsI(m, "id");
        var p = Pigs.ById(id);
        if (pigDead.Add(id) && p != null && p.Go != null) p.Go.SetActive(false);
        Hud.Float("Свинья потеряна!", "#ff8a8a");
      } else if (k == "pigsafe") {
        int id = AsI(m, "id");
        var p = Pigs.ById(id);
        if (p != null) p.Safe = true;
        Hud.Float("Свинья в загоне!", "#9ad89a");
      } else if (k == "phurt") {
        // урон доставляется только своей цели; id 0 — хост (как в оригинале)
        int pid = AsI(m, "pid");
        if (pid == Game.MyId || (IsHost && pid == 0)) {
          Game.Hp = Mathf.Max(0f, Game.Hp - AsF(m, "dmg"));
          Hud.Refresh();
        }
      } else if (k == "win" || k == "lose") {
        if (!ended) {
          ended = true;
          Hud.Float(k == "win" ? "ГОН УДАЛСЯ! Стадо в загоне — настоящий свинопас 90-х!" : "СВИНЬИ ПОТЕРЯНЫ. Попробуйте снова — вместе!",
            k == "win" ? "#ffd97a" : "#ff8a8a");
        }
      }
    }

    // ------------------------------------------------------------
    // Отправка (mpSendMsg: свой клиент -> сервер-релей -> остальным).
    // ------------------------------------------------------------
    static void SendRaw(string raw) {
      var c = client;
      if (c != null) c.Send(raw);
    }

    static void SendCevent(string inner) { SendRaw("{\"t\":\"cevent\"," + inner + "}"); }

    static void ApplyEventJson(string raw) {
      try {
        if (CoopJson.Parse(raw) is Dictionary<string, object> m) ApplyEvent(m);
      } catch { }
    }

    static string MsgJoin(string name) {
      return "{\"t\":\"join\",\"name\":" + JStr(name) + ",\"ver\":\"unity1\"}";
    }

    static string MsgCcoop() { return "{\"t\":\"ccoop\",\"seed\":" + Game.WorldSeed + "}"; }

    static string MsgChit(int eid, float dmg) {
      return "{\"t\":\"chit\",\"eid\":" + eid + ",\"dmg\":" + F1(dmg) + "}";
    }

    // ------------------------------------------------------------
    // Мелкие хелперы.
    // ------------------------------------------------------------
    static Enemy EnemyById(int id) {
      foreach (var e in Enemy.All) if (e.Id == id) return e;
      return null;
    }

    static ShopData ShopById(int id) {
      foreach (var s in Shops.All) if (s.Id == id) return s;
      return null;
    }

    static int WeaponIndex(string w) {
      switch (w) {
        case "fist": return 0;
        case "knuckle": return 1;
        case "rebar": return 2;
        case "brick": return 3;
        case "revolver": return 4;
        default: return -1;
      }
    }

    static void AddItem(string item, int n) {
      switch (item) {
        case "food": Game.Food += n; break;
        case "ammo": Game.Ammo += n; break;
        case "money": Game.Money += n; break;
        case "scrap": Game.Scrap += n; break;
        case "cloth": Game.Cloth += n; break;
        case "medkit": Game.Medkits += n; break;
      }
    }

    static string RuItem(string id) {
      switch (id) {
        case "scrap": return "металл";
        case "cloth": return "ткань";
        case "food": return "еда";
        case "ammo": return "патроны";
        case "money": return "деньги";
        default: return "аптечка";
      }
    }

    static void MarkLooted(int id) {
      if (id < 0) return;
      Loot.MarkOpened(id); // сохраняет флаг и применяет визуал, если ящик загружен
    }

    static float Dist(float x1, float z1, float x2, float z2) {
      float dx = x1 - x2, dz = z1 - z2;
      return Mathf.Sqrt(dx * dx + dz * dz);
    }

    static string Cut(string s, int max) {
      if (string.IsNullOrEmpty(s)) return s;
      return s.Length <= max ? s : s.Substring(0, max);
    }

    // ---- форматирование чисел (toFixed в оригинале) ----
    static string F1(float v) { return ((double)Math.Round(v, 1)).ToString("0.#", CultureInfo.InvariantCulture); }
    static string F2(float v) { return ((double)Math.Round(v, 2)).ToString("0.##", CultureInfo.InvariantCulture); }

    static string JStr(string s) {
      if (s == null) s = "";
      var sb = new StringBuilder(s.Length + 2).Append('"');
      foreach (char c in s) {
        if (c == '"' || c == '\\') { sb.Append('\\').Append(c); continue; }
        if (c < 0x20) { sb.Append("\\u").Append(((int)c).ToString("x4")); continue; }
        sb.Append(c);
      }
      return sb.Append('"').ToString();
    }

    // ---- доступ к полям разобранного JSON ----
    static int AsI(object o) { return o is double d ? (int)d : 0; }
    static int AsI(object o, int def) { return o is double d ? (int)d : def; }
    static float AsF(object o) { return o is double d ? (float)d : 0f; }
    static float AsF(Dictionary<string, object> m, string k) { object o; return m.TryGetValue(k, out o) ? AsF(o) : 0f; }
    static int AsI(Dictionary<string, object> m, string k) { object o; return m.TryGetValue(k, out o) ? AsI(o) : 0; }
    static int AsI(Dictionary<string, object> m, string k, int def) { object o; return m.TryGetValue(k, out o) ? AsI(o) : def; }
    static string AsStr(Dictionary<string, object> m, string k) {
      object o; return m.TryGetValue(k, out o) && o is string s ? s : null;
    }
    static string AsStr(Dictionary<string, object> m, string k, string def) {
      object o; return m.TryGetValue(k, out o) && o is string s ? s : def;
    }

    // ------------------------------------------------------------
    // Мини-парсер JSON (внешних зависимостей нет): Dictionary/List/double/string/bool/null.
    // ------------------------------------------------------------
    static class CoopJson {
      public static object Parse(string s) {
        int i = 0;
        return Val(s, ref i);
      }

      static void Ws(string s, ref int i) {
        while (i < s.Length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++;
      }

      static object Val(string s, ref int i) {
        Ws(s, ref i);
        if (i >= s.Length) return null;
        char c = s[i];
        if (c == '{') {
          var d = new Dictionary<string, object>();
          i++;
          Ws(s, ref i);
          if (i < s.Length && s[i] == '}') { i++; return d; }
          while (true) {
            Ws(s, ref i);
            if (i >= s.Length || s[i] != '"') return d;
            var key = Str(s, ref i);
            Ws(s, ref i);
            if (i < s.Length && s[i] == ':') i++;
            d[key] = Val(s, ref i);
            Ws(s, ref i);
            if (i >= s.Length) return d;
            if (s[i] == ',') { i++; continue; }
            if (s[i] == '}') { i++; return d; }
            return d;
          }
        }
        if (c == '[') {
          var l = new List<object>();
          i++;
          Ws(s, ref i);
          if (i < s.Length && s[i] == ']') { i++; return l; }
          while (true) {
            l.Add(Val(s, ref i));
            Ws(s, ref i);
            if (i >= s.Length) return l;
            if (s[i] == ',') { i++; continue; }
            if (s[i] == ']') { i++; return l; }
            return l;
          }
        }
        if (c == '"') return Str(s, ref i);
        if (c == 't') { i += 4; return true; }
        if (c == 'f') { i += 5; return false; }
        if (c == 'n') { i += 4; return null; }
        int st = i;
        while (i < s.Length && (s[i] == '-' || s[i] == '+' || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || (s[i] >= '0' && s[i] <= '9'))) i++;
        double.TryParse(s.Substring(st, i - st), NumberStyles.Float, CultureInfo.InvariantCulture, out double num);
        return num;
      }

      static string Str(string s, ref int i) {
        i++; // открывающая кавычка
        var sb = new StringBuilder();
        while (i < s.Length) {
          char c = s[i++];
          if (c == '"') break;
          if (c == '\\' && i < s.Length) {
            char e = s[i++];
            switch (e) {
              case '"': sb.Append('"'); break;
              case '\\': sb.Append('\\'); break;
              case '/': sb.Append('/'); break;
              case 'b': sb.Append('\b'); break;
              case 'f': sb.Append('\f'); break;
              case 'n': sb.Append('\n'); break;
              case 'r': sb.Append('\r'); break;
              case 't': sb.Append('\t'); break;
              case 'u':
                if (i + 4 <= s.Length) {
                  if (int.TryParse(s.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int code))
                    sb.Append((char)code);
                  i += 4;
                }
                break;
            }
          } else sb.Append(c);
        }
        return sb.ToString();
      }
    }
  }
}

using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace Tropa {
  /** Реплика диалога (порт DialogLine из dialogs-data.ts). */
  public struct DialogLine {
    public string Who, Text;
    public DialogLine(string who, string text) { Who = who; Text = text; }
  }

  /** Сюжетная кампания: машина состояний, диалоги, выборы, финалы
      (порт main.ts + state.ts + dialogs.ts + panels.ts).
      Сцены строят StoryScenes.*, механики — StoryRide/StoryChase/StoryEscape/StoryMarket/StoryFight. */
  public static class Campaign {
    public enum St { None, Village, Ride, City, Market, Chase, Escape, Done }
    public static St State = St.None;

    public static int Pigs = 3;        // свиньи в телеге
    public static float Money;         // рубли
    public static int Sayings;         // собрано поговорок
    public static int Cats;            // накормлено котиков
    public static string PlayerChoice; // pay | give | refuse
    public static bool Ngp;            // Новая Игра+
    public static float StartT;
    static bool cityMetGang;

    static GameObject uiRoot;
    static Canvas canvas;
    static Text dlgWho, dlgText, choiceTitleT, choiceBody, panelTitle, panelText, panelStats, panelHint, hudLine;
    static GameObject dlgPanelGo, chPanelGo, bigPanelGo;

    // ---- диалог (порт dialogs.ts) ----
    static List<DialogLine> dlg; static int dlgStep; static float dlgChar; static bool dlgFull;
    static Action dlgEnd;
    public static bool DialogOpen { get { return dlg != null; } }

    // ---- выбор (порт panels.ts showChoice) ----
    static bool choiceOpen;
    public static bool ChoiceOpen { get { return choiceOpen; } }
    static string[] choiceLabels; static Action[] choiceActs;

    // ---- финал / провал / награда ----
    static bool endingOpen, failOpen, rewardOpen;
    static Action failAction;
    public static bool OverlayOpen { get { return DialogOpen || choiceOpen || endingOpen || failOpen || rewardOpen; } }

    // ---- коллекционные поговорки: светящиеся кубы на дорогах ----
    static readonly List<Vector3> sayingSpots = new List<Vector3>();
    static readonly List<string> sayingTexts = new List<string>();
    static readonly List<Transform> sayingGos = new List<Transform>();

    //================= запуск / переходы =================

    /** Старт кампании из меню «СЮЖЕТ — СОЛО» (или клавиши M в открытом мире). */
    public static void Start() {
      if (State != St.None) return;
      Player.Frozen = true;
      Pigs = 3; Money = 0; Sayings = 0; Cats = 0; PlayerChoice = null;
      StartT = Time.time;
      BuildUi();
      Go(St.Village);
      Hud.Float("Кампания: деревня. Диалог — Space/ЛКМ", "#ffd97a");
    }

    /** Завершить текущую сцену и перейти к следующей. */
    public static void Next(St s) { Go(s); }

    static void Go(St s) {
      State = s;
      ClearWorld();
      switch (s) {
        case St.Village:
          StoryScenes.VillageBuild();
          StoryCats.Spawn("village");
          DialogRun(DialogsData.Village, delegate { Next(St.Ride); });
          break;
        case St.Ride:
          StoryScenes.RideBuild();
          StoryCats.Spawn("ride");
          DialogRun(DialogsData.Ride, null);
          StoryRide.Begin();
          break;
        case St.City:
          StoryScenes.CityBuild();
          StoryCats.Spawn("city");
          cityMetGang = false;
          break;
        case St.Market:
          StoryScenes.MarketBuild();
          StoryCats.Spawn("market");
          StoryMarket.Begin();
          break;
        case St.Chase:
          StoryScenes.ChaseBuild();
          StoryChase.Begin();
          break;
        case St.Escape:
          StoryScenes.EscapeBuild();
          StoryCats.Spawn("escape");
          DialogRun(DialogsData.EscapeIntro, null);
          StoryEscape.Begin();
          break;
      }
      SpawnSaying(s);
    }

    /** Полная очистка мира открытой версии перед сценой кампании. */
    static void ClearWorld() {
      var keep = new[] { "~Game", "~Camera", "~Sun", "~Canvas", "~StoryUi",
        "~Menu", "~Music", "~MusicUi", "~Pause", "~EventSystem", "~Sfx" };
      var roots = UnityEngine.SceneManagement.SceneManager.GetActiveScene().GetRootGameObjects();
      foreach (var go in roots) {
        if (Array.IndexOf(keep, go.name) >= 0) continue;
        UnityUtil.Destroy(go);
      }
      Wolf.Clear();
      Tropa.Pigs.ClearAll();
      Loot.ClearAll();
      Shops.ClearAll();
      Streaming.Notes.Clear();
      Enemy.All.Clear();
      Obstacles.Reset();
      sayingSpots.Clear();
      sayingGos.Clear();
      sayingTexts.Clear();
    }

    //================= главный тик кампании =================

    public static void Tick(float dt) {
      if (State == St.None) return;
      Player.Frozen = OverlayOpen || State == St.Village;

      if (DialogOpen) {
        var full = dlg[dlgStep].Text;
        if (!dlgFull) {
          dlgChar += dt * 55f; // как в оригинале: 55 знаков/с
          if (dlgChar >= full.Length) { dlgChar = full.Length; dlgFull = true; }
          dlgText.text = full.Substring(0, Mathf.FloorToInt(dlgChar));
        }
        if (Input.GetKeyDown(KeyCode.Space) || Input.GetKeyDown(KeyCode.Return) || Input.GetMouseButtonDown(0)) Advance();
      } else if (choiceOpen) {
        if (Input.GetKeyDown(KeyCode.Alpha1) || Input.GetKeyDown(KeyCode.Keypad1)) Pick(0);
        if (Input.GetKeyDown(KeyCode.Alpha2) || Input.GetKeyDown(KeyCode.Keypad2)) Pick(1);
        if (Input.GetKeyDown(KeyCode.Alpha3) || Input.GetKeyDown(KeyCode.Keypad3)) Pick(2);
      } else if (endingOpen) {
        if (Input.GetKeyDown(KeyCode.R)) Restart();
        if (Input.GetKeyDown(KeyCode.N) && !Ngp) { Ngp = true; Restart(); }
      } else if (failOpen) {
        if (Input.GetKeyDown(KeyCode.Space) || Input.GetKeyDown(KeyCode.Return)) {
          failOpen = false;
          var a = failAction; failAction = null;
          if (a != null) a();
        }
      } else if (rewardOpen) {
        if (Input.GetKeyDown(KeyCode.Space) || Input.GetKeyDown(KeyCode.Return) || Input.GetMouseButtonDown(0)) rewardOpen = false;
      } else {
        if ((State == St.Village || State == St.City || State == St.Market || State == St.Escape) && Input.GetKeyDown(KeyCode.F)) FeedCat();
        switch (State) {
          case St.Ride: StoryRide.Tick(); break;
          case St.City: CityTick(); break;
          case St.Market: StoryMarket.Tick(); break;
          case St.Chase: StoryChase.Tick(); break;
          case St.Escape: StoryEscape.Tick(); break;
        }
        SayingsTick();
      }
      DrawDynamic();
    }

    //================= город (city) =================

    static void CityTick() {
      // границы улицы, как walkUpdate(dt, -60, 8)
      if (Player.Z > 8) Player.Z = 8;
      if (Player.Z < -60) Player.Z = -60;
      // банда у ворот
      if (!cityMetGang && Player.Z < -16) {
        cityMetGang = true;
        DialogRun(DialogsData.City, ShowAtamanChoice);
      }
      if (cityMetGang && StoryFight.Active) StoryFight.Tick();
    }

    static void ShowAtamanChoice() {
      Choice3(DialogsData.CityChoiceTitle, DialogsData.CityChoice, new Action[] {
        delegate { PickAtaman("pay"); },
        delegate { PickAtaman("give"); },
        delegate { PickAtaman("refuse"); }
      });
    }

    static void PickAtaman(string v) {
      PlayerChoice = v;
      if (v == "give" && Pigs > 0) { Pigs--; Float("−1 свинья", "#ff9aa8"); }
      DialogRun(PrefightFor(v), delegate { StoryFight.Begin(); });
    }

    static DialogLine[] PrefightFor(string v) {
      if (v == "pay") return DialogsData.PrefightPay;
      if (v == "give") return DialogsData.PrefightGive;
      return DialogsData.PrefightRefuse;
    }

    //================= диалоги =================

    /** Одну реплику в очередь текущего диалога. */
    public static void Dialog(string who, string text) {
      if (dlg == null) { dlg = new List<DialogLine>(); dlgStep = 0; dlgChar = 0; dlgFull = false; dlgEnd = null; }
      dlg.Add(new DialogLine(who, text));
    }

    /** Сбросить очередь и показать сразу. */
    public static void DialogNow(string who, string text) {
      dlg = null;
      Dialog(who, text);
    }

    /** Показать диалог целиком; onDone — действие после последней реплики (порт dispatcher). */
    public static void DialogRun(DialogLine[] lines, Action onDone) {
      if (lines == null || lines.Length == 0) { if (onDone != null) onDone(); return; }
      dlg = new List<DialogLine>(lines);
      dlgStep = 0; dlgChar = 0; dlgFull = false; dlgEnd = onDone;
    }

    static void Advance() {
      var line = dlg[dlgStep];
      if (!dlgFull) { dlgChar = line.Text.Length; dlgFull = true; return; }
      dlgStep++; dlgChar = 0; dlgFull = false;
      if (dlgStep >= dlg.Count) {
        dlg = null;
        var e = dlgEnd; dlgEnd = null;
        if (e != null) e();
      }
    }

    //================= выборы =================

    public static void Choice(string title, string a, string b, Action onA, Action onB) {
      Choice3(title, new[] { a, b }, new[] { onA, onB });
    }

    /** Панель выбора с 2-3 вариантами (в оригинале у атамана и купца по 3). */
    public static void Choice3(string title, string[] labels, Action[] acts) {
      choiceLabels = labels; choiceActs = acts; choiceOpen = true;
      if (choiceTitleT != null) choiceTitleT.text = title;
      if (choiceBody != null) {
        var s = "";
        for (int i = 0; i < labels.Length; i++) {
          var lbl = labels[i];
          if (lbl != null && lbl.Length > 2 && lbl[0] >= '1' && lbl[0] <= '9' && lbl[1] == '.') s += lbl + "\n";
          else s += (i + 1) + ". " + lbl + "\n";
        }
        choiceBody.text = s;
      }
    }

    static void Pick(int i) {
      if (!choiceOpen || choiceActs == null || i >= choiceActs.Length) return;
      choiceOpen = false;
      var a = choiceActs[i]; choiceActs = null;
      if (a != null) a();
    }

    //================= финал / провал / награда =================

    /** Финал кампании (порт showEnding): текст по свиньям/деньгам + оценка S/A/B/C. */
    public static void Ending(int kind) {
      endingOpen = true;
      State = St.Done;
      bool boots = Money >= 40;
      string choiceLine = PlayerChoice == "pay"
        ? "Ты пытался договориться с бандитами — и это сберегло тебе шкуру."
        : PlayerChoice == "give"
          ? "Одной свиньёй ты откупил дорогу — она этого не забудет."
          : "Ты ни за что не отступил — и свиньи этого не забыли.";
      string text;
      if (Pigs > 0 && boots) {
        text = "Ворота позади, сторожа — тем более. Свиньи целы, а на вырученные деньги — мамке новые сапоги, и ещё останется. " + choiceLine;
      } else if (Pigs > 0) {
        text = "Ворота позади, свиньи целы, а сапоги... «Голь на выдумки хитра» — слупишь в другой раз. " + choiceLine;
      } else if (boots) {
        text = "Ворота позади, сапоги будут — да только кузов-то пуст: всех голубушек продал. Рыжуха молчит... " + choiceLine;
      } else {
        text = "Ворота позади — а в руках ветер. Ни денег, ни свиней. «Долг платежом красен», как говорится... " + choiceLine;
      }
      if (Sayings >= Tropa.Sayings.Total) {
        text += " (Секрет: все четыре поговорки дороги собраны — мудрости у тебя теперь на всю волость!)";
      }
      if (panelTitle != null) panelTitle.text = "ГЛАВА 2: «НОЧНАЯ ТРОПА»";
      if (panelText != null) panelText.text = text;

      float timeS = Mathf.Max(1, Time.time - StartT);
      int points = Pigs * 30 + Mathf.FloorToInt(Money / 10) * 5 + Sayings * 10 + (Ngp ? 15 : 0);
      string grade = points >= 140 ? "S" : points >= 100 ? "A" : points >= 60 ? "B" : "C";
      if (panelStats != null) {
        panelStats.text = "Время: " + Mathf.FloorToInt(timeS / 60) + " мин " + Mathf.FloorToInt(timeS % 60) + " с · Свиньи: " + Pigs +
          "/3 · Деньги: " + (int)Money + " р. · Поговорки: " + Sayings + "/" + Tropa.Sayings.Total +
          (Ngp ? " · Новая Игра+" : "") + " · Оценка: " + grade;
      }
      if (panelHint != null) panelHint.text = "R — сыграть заново · N — Новая Игра+";
    }

    /** Экран провала; retry — что делать по Space (порт showFail). */
    public static void Fail(string title, string reason, Action retry) {
      failOpen = true;
      failAction = retry;
      if (panelTitle != null) panelTitle.text = title;
      if (panelText != null) panelText.text = reason;
      if (panelStats != null) panelStats.text = "";
      if (panelHint != null) panelHint.text = "Space — попробовать снова";
    }

    static void Restart() {
      State = St.None;
      endingOpen = false; failOpen = false; rewardOpen = false;
      dlg = null; choiceOpen = false;
      Start();
    }

    //================= котики и поговорки =================

    static void FeedCat() {
      if (StoryCats.TryFeed(Player.X, Player.Z)) {
        Cats++;
        Float("+1 котик!", "#ffd97a");
        if (Cats >= StoryCats.Goal) {
          rewardOpen = true;
          if (panelTitle != null) panelTitle.text = "НАГРАДА ЗА КОТИКОВ";
          if (panelText != null) panelText.text = "Ты накормил всех котиков города. Рыжая шайка уважает тебя и обещает мурчать в твою честь.";
          if (panelStats != null) panelStats.text = "";
          if (panelHint != null) panelHint.text = "Space — продолжить";
        }
      } else {
        Float("Рядом нет котика", "#e8e0d0");
      }
    }

    static void SpawnSaying(St s) {
      // позиции от старта игрока: строитель сцены уже поставил Player.SetPos
      string key = null;
      if (s == St.Ride) key = "ride";
      else if (s == St.City) key = "city";
      else if (s == St.Market) key = "market";
      else if (s == St.Escape) key = "escape";
      if (key == null) return;
      // дорога ride: куб ставлю прямо на колею (телега x±3.7), иначе не собрать
      var p = s == St.Ride ? new Vector3(1.5f, 1.05f, 60f) : new Vector3(Player.X + 6f, 1.05f, Player.Z + 4f);
      sayingSpots.Add(p);
      sayingTexts.Add(Tropa.Sayings.Get(key));
      var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
      UnityUtil.Destroy(go.GetComponent<Collider>());
      go.transform.localScale = new Vector3(0.5f, 0.5f, 0.5f);
      go.transform.position = p;
      go.GetComponent<Renderer>().sharedMaterial = WorldGen.Mat(new Color32(0xff, 0xe0, 0x8a, 0xff));
      sayingGos.Add(go.transform);
    }

    static void SayingsTick() {
      for (int i = sayingGos.Count - 1; i >= 0; i--) {
        var t = sayingGos[i];
        if (t == null) { sayingGos.RemoveAt(i); continue; }
        t.rotation = Quaternion.Euler(0, t.rotation.eulerAngles.y + Time.deltaTime * 120f, 0);
        t.position = new Vector3(t.position.x, 1.05f + Mathf.Sin(Time.time * 3f) * 0.1f, t.position.z);
        var dx = Player.X - t.position.x; var dz = Player.Z - t.position.z;
        if (dx * dx + dz * dz < 4f) {
          Sayings++;
          Float("Поговорка: " + sayingTexts[i], "#ffe08a");
          UnityUtil.Destroy(t.gameObject);
          sayingGos.RemoveAt(i);
        }
      }
    }

    //================= мелочи =================

    public static void Float(string msg, string colorHex) { Hud.Float(msg, colorHex); }
    public static void AddSaying() { Sayings++; }
    public static void AddCat() { Cats++; }

    static void DrawDynamic() {
      if (dlgPanelGo != null) dlgPanelGo.SetActive(DialogOpen);
      if (chPanelGo != null) chPanelGo.SetActive(choiceOpen);
      if (bigPanelGo != null) bigPanelGo.SetActive(endingOpen || failOpen || rewardOpen);
      if (hudLine != null) {
        hudLine.text = "Свиньи: " + Pigs + "/3 · Деньги: " + (int)Money + " р. · Поговорки: " + Sayings + "/" + Tropa.Sayings.Total + " · Котики: " + Cats + " · F — котик";
      }
    }

    //================= uGUI-панели кампании =================

    static void BuildUi() {
      if (uiRoot != null) return;
      uiRoot = new GameObject("~StoryUi");
      if (Application.isPlaying) UnityEngine.Object.DontDestroyOnLoad(uiRoot);
      canvas = uiRoot.AddComponent<Canvas>();
      canvas.renderMode = RenderMode.ScreenSpaceOverlay;
      var scaler = canvas.gameObject.AddComponent<CanvasScaler>();
      scaler.referenceResolution = new Vector2(1280, 720);
      var font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

      // строка состояния кампании
      hudLine = Label(font, 20, 692, 900, 26, 17, new Color32(0xff, 0xe0, 0xb0, 0xff));

      // диалог: шторка снизу
      var dlgPanel = Panel(120, 16, 1040, 170, new Color32(10, 12, 18, 215));
      dlgPanelGo = dlgPanel.gameObject;
      dlgWho = Label(font, 24, 122, 990, 28, 20, new Color32(0xff, 0xd9, 0x7a, 0xff));
      dlgWho.transform.SetParent(dlgPanel, false);
      dlgText = Label(font, 24, 20, 990, 96, 19, new Color32(0xf5, 0xf2, 0xea, 0xff));
      dlgText.transform.SetParent(dlgPanel, false);

      // выбор: центр
      var chPanel = Panel(340, 240, 600, 240, new Color32(16, 18, 26, 235));
      chPanelGo = chPanel.gameObject;
      choiceTitleT = Label(font, 20, 190, 560, 34, 22, new Color32(0xff, 0xd9, 0x7a, 0xff));
      choiceTitleT.transform.SetParent(chPanel, false);
      choiceBody = Label(font, 30, 24, 540, 160, 20, new Color32(0xf5, 0xf2, 0xea, 0xff));
      choiceBody.transform.SetParent(chPanel, false);

      // финал / провал / награда: центральный экран
      var bigPanel = Panel(190, 150, 900, 420, new Color32(12, 14, 20, 240));
      bigPanelGo = bigPanel.gameObject;
      panelTitle = Label(font, 30, 360, 840, 36, 26, new Color32(0xff, 0xd9, 0x7a, 0xff));
      panelTitle.transform.SetParent(bigPanel, false);
      panelText = Label(font, 30, 130, 840, 200, 20, new Color32(0xf5, 0xf2, 0xea, 0xff));
      panelText.transform.SetParent(bigPanel, false);
      panelStats = Label(font, 30, 70, 840, 50, 18, new Color32(0xc0, 0xd8, 0xf0, 0xff));
      panelStats.transform.SetParent(bigPanel, false);
      panelHint = Label(font, 30, 16, 840, 30, 16, new Color32(0x90, 0x98, 0xa8, 0xff));
      panelHint.transform.SetParent(bigPanel, false);
    }

    static RectTransform Panel(float x, float y, float w, float h, Color32 c) {
      var go = new GameObject("~spanel");
      go.transform.SetParent(uiRoot.transform, false);
      var rt = go.AddComponent<RectTransform>();
      rt.anchorMin = new Vector2(0, 0); rt.anchorMax = new Vector2(0, 0);
      rt.anchoredPosition = new Vector2(x, y);
      rt.sizeDelta = new Vector2(w, h);
      var img = go.AddComponent<Image>();
      img.color = c;
      return rt;
    }

    static Text Label(Font font, float x, float y, float w, float h, int size, Color32 c) {
      var go = new GameObject("~slabel");
      var rt = go.AddComponent<RectTransform>();
      rt.anchorMin = new Vector2(0, 0); rt.anchorMax = new Vector2(0, 0);
      rt.anchoredPosition = new Vector2(x, y);
      rt.sizeDelta = new Vector2(w, h);
      var t = go.AddComponent<Text>();
      t.color = c;
      t.fontSize = size;
      t.font = font;
      t.horizontalOverflow = HorizontalWrapMode.Wrap;
      t.verticalOverflow = VerticalWrapMode.Overflow;
      t.supportRichText = false;
      return t;
    }
  }
}

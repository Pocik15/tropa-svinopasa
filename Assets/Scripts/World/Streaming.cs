using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /** Бесконечный мир: дорога идёт на юг через чанки по 120 м, стримятся вокруг игрока.
      Раз в ~км (BranchEvery чанков) от дороги уходит ветка к заброшенной деревне
      со знаком-названием (список взят с urban3p.ru): спереди чистое название,
      сзади — то же, перечёркнутое красным. Людей нет: только волки, лут и заметки. */
  public static class Streaming {
    public const float ChunkLen = 120f;
    public const float HalfWidth = 175f;
    public const int Ahead = 3, Behind = 2;
    public const int BranchEvery = 8;         // ~960 м между развилками
    public const float PenZ = -80f;           // загон для свиней у старта
    public const float PenR = 14f;
    public const float RespawnZ = -58f;

    static readonly Dictionary<int, GameObject> chunks = new Dictionary<int, GameObject>();
    static Transform worldRoot, dynRoot;
    static int seed;
    static int lastCenter = int.MinValue;
    static readonly HashSet<int> readNotes = new HashSet<int>();

    public static Transform DynRoot { get { return dynRoot; } }

    // Названия деревень с urban3p.ru (category/cities, страницы 1-13)
    public static readonly string[] VillageNames = {
      "БЫГАН", "КОСПАШ", "ВЯЖИЩЕ", "СОСНОВКА", "СЕТКУЛОВКА", "КАРАМКЕН",
      "НОВОСТРОЙКА", "ЗАРЕЧНЫЙ", "ВЕРХНИЙ ЧЕПАРО", "РОЖДЕСТВЕНО", "ОКТЯБРЬСКИЙ",
      "ГУДАА", "ШЕЛОМОВО", "ЭСТОНКА", "ШИЛИХА", "ГАВРИЛОВКА", "КАЗАНКА",
      "БОДИНАК", "ДЕРБЫШИ", "ЖУКЛИНО", "ЗАПОВЕДНОЕ", "КУВШИНСКАЯ САЛМА",
      "НЯЛ", "АГАНИНО", "МАРКОВО", "ПЛАТОНОВКА", "МАЛИНОВКА", "БАДЬЯ",
      "БОЧКАРИ", "СТРЕЛКА", "МУРЮК", "ЯСНОЕ", "БОЛЬШИЕ КРЫШКИ",
      "ДАЛЬНИЙ КЛИН", "УЛЬКЕН", "МИРНЫЙ", "БЕРЁЗОВКА", "НОВАЯ ТРЁКА",
      "ОРЕВИЧИ", "МАЗАРДЖУХ", "РУССКО-СИДОРОВКА", "МУНГУЙ", "СОЛНЕЧНЫЙ",
      "СТАРЫЙ БАР", "ХМЕЛИНА", "ВХОДНОЙ", "КРЕСТЫ", "ЛЕСНОЙ",
      "ЗАПОЛЯРНЫЙ", "ВЕРХНИЙ КИЛЬДИН", "ДРОНЬКИ", "ЯМКИНО", "БОРЩЕВКА",
      "АНДРЕЕВЦЫ", "ПОГОННОЕ", "КРАСНИЦКИЙ", "НОВОЕ ПОЛЕ", "ЛЕСНИЧЕСТВО",
      "МУЛЬДА", "ОСМЕРИЦЫ", "РУЧИМ", "ВЕПРЫ", "НАДТОЧАЕВКА",
      "ХОЛМ", "ДОБРЯНКИ", "РОЖАВА", "БЕЛАЯ СОРОКА", "ДЁРНОВИЧИ",
      "ДОВЛЯДЫ", "МИХАЙЛОВКА", "ВАФИЯ", "ПОЛЯНА"
    };

    // Деревенские заметки: читаются по E возле светящегося листа
    static readonly string[] NoteTexts = {
      "Записка: «Корова ушла в лес второй день. Верните её, она одна боится»",
      "Записка: «Не ходи по рельсам ночью. Поезд не остановится, а волки остановятся»",
      "Записка: «Мы уехали. Дети смеялись, а я смотрела назад — тут было тихо»",
      "Записка: «Знак поставили в 1962-м. С тех пор никто не спрашивал, почему»",
      "Записка: «Хлеб ещё в амбаре. Если найдёшь — съешь сам, я больше не вернусь»",
      "Записка: «Волки здесь не дикие. Они ждут, когда закончится еда»",
      "Записка: «Колонка играет по воскресеньям. Никто не включает радио»",
      "Записка: «Перечёркнутый знак — это не шутка. Это предупреждение»",
      "Записка: «Дорога уходит на юг. На север никто не ходил с 1990 года»",
      "Записка: «Свиньи знают дорогу домой лучше людей. Проверь»",
      "Записка: «Мы перечеркнули название, чтоб не звали»",
      "Записка: «Тихо здесь. Слишком тихо. Пойдёмте»"
    };

    public class Note {
      public float X, Z;
      public GameObject Go;
      public string Text;
      public int Chunk;
      public bool Read;
    }
    public static readonly List<Note> Notes = new List<Note>();

    public static void Init(int worldSeed) {
      seed = worldSeed;
      Reset();
      worldRoot = new GameObject("~World").transform;
      dynRoot = new GameObject("~Dyn").transform;
      lastCenter = int.MinValue;
      Tick(true);
    }

    /** Полный сброс (кооп-пересборка / после очистки мира кампании). */
    public static void Reset() {
      foreach (var kv in chunks)
        if (kv.Value != null) UnityUtil.Destroy(kv.Value);
      chunks.Clear();
      if (worldRoot != null) UnityUtil.Destroy(worldRoot.gameObject);
      if (dynRoot != null) UnityUtil.Destroy(dynRoot.gameObject);
      dynRoot = null;
      worldRoot = null;
      Wolf.Clear();
      Pigs.ClearAll();
      Loot.ClearAll();
      Shops.ClearAll();
      Notes.Clear();
      readNotes.Clear();
      Obstacles.Reset();
      lastCenter = int.MinValue;
    }

    public static int ChunkOf(float z) { return Mathf.FloorToInt(-z / ChunkLen); }
    /** Z-координата центра чанка i (чанк i покрывает z от -i*120 до -(i+1)*120). */
    public static float ChunkZ(int i) { return -(i + 0.5f) * ChunkLen; }

    public static void Tick(bool force = false) {
      if (worldRoot == null) { Init(seed); return; } // мир очищен сюжетной кампанией
      int c = ChunkOf(Player.Z);
      if (!force && c == lastCenter) return;
      lastCenter = c;
      // догружаем вперёд (на юг) и немного назад
      for (int i = c - Behind; i <= c + Ahead; i++) Ensure(i);
      // выгружаем всё, что дальше радиуса; стартовый чанк и ферма всегда живы
      var dead = new List<int>();
      foreach (var kv in chunks) {
        int i = kv.Key;
        bool keep = (i >= c - Behind && i <= c + Ahead) || i == -1 || i == 0;
        if (!keep) dead.Add(i);
      }
      foreach (int i in dead) Unload(i);
    }

    static void Ensure(int i) {
      if (chunks.ContainsKey(i)) return;
      if (worldRoot == null) return;
      var rnd = new Seed((uint)(seed ^ (i * 2654435761 + 12345)));
      var go = new GameObject("~chunk" + i);
      go.transform.SetParent(worldRoot, false);
      BuildChunk(go.transform, i, rnd);
      chunks[i] = go;
    }

    static void Unload(int i) {
      GameObject go;
      if (chunks.TryGetValue(i, out go)) {
        if (go != null) UnityUtil.Destroy(go);
        chunks.Remove(i);
      }
      Obstacles.RemoveChunk(i);
      Wolf.DespawnChunk(i);
      Pigs.RelocateChunk(i);
      Loot.DespawnChunk(i);
      Shops.DespawnChunk(i);
      for (int k = Notes.Count - 1; k >= 0; k--) if (Notes[k].Chunk == i) Notes.RemoveAt(k);
    }

    // ================= строим чанк =================

    static void BuildChunk(Transform w, int i, Seed rnd) {
      float zc = ChunkZ(i);
      float z0 = -i * ChunkLen;            // северная граница чанка
      // земля и дорога (с напуском 0.4 м, чтобы не было стыков)
      WorldGen.Plane(w, HalfWidth * 2 + 20, ChunkLen + 0.4f, WorldGen.GroundM, 0, 0, zc);
      WorldGen.Plane(w, 9, ChunkLen + 0.4f, WorldGen.RoadM, 0, 0.02f, zc);
      // разметка по краям, привязана к абсолютным координатам (стыкуется между чанками)
      for (int k = i * 15; k < (i + 1) * 15; k++) {
        float z = -k * 8f;
        foreach (var dx in new[] { -3.2f, 3.2f }) {
          var dash = WorldGen.Box(w, 0.25f, 0.01f, 3, WorldGen.DashM, dx, 0.03f, z);
          dash.GetComponent<Renderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }
      }
      // рельсы и шпалы
      foreach (var rx in new[] { -1.9f, 1.9f })
        WorldGen.Box(w, 0.22f, 0.14f, ChunkLen + 0.4f, WorldGen.RailM, rx, 0.25f, zc);
      for (int k = i * 50; k < (i + 1) * 50; k++)
        WorldGen.Box(w, 4.6f, 0.12f, 0.35f, WorldGen.TieM, 0, 0.12f, -k * 2.4f);
      // фонари
      for (int k = -(-i * 5); k < (i + 1) * 5; k++) {
        float z = -k * 26f;
        if (z > z0 + 4 || z < z0 - ChunkLen - 4) continue;
        foreach (var px in new[] { -7.5f, 7.5f }) {
          WorldGen.Box(w, 0.2f, 7, 0.2f, WorldGen.PoleM, px, 3.5f, z);
          WorldGen.Box(w, 1.6f, 0.1f, 0.1f, WorldGen.PoleM, px, 6.6f, z);
        }
      }
      // брошенная машина — редко
      if (rnd.Chance(0.2f)) Wreck(w, rnd, i, zc);
      // лут-ящик у обочины — редко
      if (rnd.Chance(0.3f))
        Loot.AddChunk(w, (rnd.Chance(0.5f) ? -1 : 1) * rnd.Range(10f, 40f),
          zc + rnd.Range(-45f, 45f), i);
      // магазин/заправка раз в ~10 чанков
      if (i > 0 && i % 10 == 3)
        Shops.BuildOne(w, (rnd.Chance(0.5f) ? -12f : 12f), zc + rnd.Range(-30f, 30f), rnd.Chance(0.5f), i, i);
      // волки: стайка в ~30% чанков, стартовая ферма остаётся безопасной
      if (i > 0 && rnd.Chance(0.3f)) {
        int n = rnd.Int(2, 4);
        float wx = (rnd.Chance(0.5f) ? -1 : 1) * rnd.Range(15f, 60f);
        Wolf.SpawnPack(w, wx, zc + rnd.Range(-40f, 40f), n, i);
      }
      // шесть свиней — по одной в первых шести чанках (цель игры)
      if (i >= 0 && i < Pigs.Total)
        Pigs.AddPig(i, (rnd.Chance(0.5f) ? -1 : 1) * rnd.Range(8f, 30f), zc + rnd.Range(-35f, 35f));

      // стартовая ферма: амбар и загон в чанке 0
      if (i == 0) Farm(w, i);

      // развилка к деревне
      if (i > 0 && i % BranchEvery == 4) Village(w, i, rnd, z0);

      // природа последней: не сажаем деревья внутри зданий, машин и на ветке
      Nature.Chunk(w, rnd, i);
    }

    static void Wreck(Transform w, Seed rnd, int chunk, float zc) {
      var cols = new[] {
        new Color32(0x8a, 0x4a, 0x3a, 0xff), new Color32(0x4a, 0x5a, 0x6a, 0xff),
        new Color32(0x6a, 0x6a, 0x5a, 0xff), new Color32(0x7a, 0x5a, 0x2a, 0xff)
      };
      var glassM = WorldGen.Mat(new Color32(0x1a, 0x22, 0x2a, 0xff));
      var wheelM = WorldGen.Mat(new Color32(0x1c, 0x1c, 0x1e, 0xff));
      float wx = (rnd.Chance(0.5f) ? -9 : 9), wz = zc + rnd.Range(-45f, 45f);
      var wreck = new GameObject("~wreck").transform;
      wreck.SetParent(w, false);
      var bodyM = WorldGen.Mat(cols[rnd.Int(0, 4)]);
      WorldGen.Box(wreck, 2, 0.75f, 4.4f, bodyM, 0, 0.72f, 0);
      WorldGen.Box(wreck, 1.85f, 0.65f, 2.1f, bodyM, 0, 1.35f, -0.3f);
      WorldGen.Box(wreck, 1.7f, 0.5f, 2.0f, glassM, 0, 1.42f, -0.3f);
      foreach (var ax in new[] { -0.95f, 0.95f })
        foreach (var az in new[] { -1.5f, 1.5f }) {
          var wheel = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
          wheel.transform.SetParent(wreck, false);
          wheel.transform.localScale = new Vector3(0.38f, 0.13f, 0.38f);
          wheel.transform.localPosition = new Vector3(ax, 0.36f, az);
          wheel.transform.localRotation = Quaternion.Euler(0, 0, 90);
          wheel.GetComponent<Renderer>().sharedMaterial = wheelM;
          wheel.isStatic = true;
        }
      WorldGen.Box(wreck, 2.1f, 0.18f, 0.2f, WorldGen.Mat(new Color32(0x9a, 0x9a, 0xa0, 0xff)), 0, 0.45f, 2.25f);
      wreck.localPosition = new Vector3(wx, 0, wz);
      wreck.localRotation = Quaternion.Euler(0, rnd.Next() * 180f, 0);
      Obstacles.Add(wx - 2.4f, wx + 2.4f, wz - 2.4f, wz + 2.4f, chunk);
    }

    /** Ферма-старт: амбар и загон, куда ведут шесть свиней. */
    static void Farm(Transform w, int chunk) {
      WorldGen.Box(w, 10, 5, 7, WorldGen.BarnM, -14, 2.5f, PenZ - 6);
      var roof = GameObject.CreatePrimitive(PrimitiveType.Cube);
      roof.transform.SetParent(w, false);
      roof.transform.localScale = new Vector3(6.4f, 2.4f, 6.4f);
      roof.transform.localPosition = new Vector3(-14, 6.2f, PenZ - 6);
      roof.transform.localRotation = Quaternion.Euler(0, 45, 0);
      roof.GetComponent<Renderer>().sharedMaterial = WorldGen.RoofM;
      roof.isStatic = true;
      Obstacles.Add(-19, -9, PenZ - 9.6f, PenZ - 2.4f, chunk);
      for (float a = 0; a < Mathf.PI * 2f; a += Mathf.PI / 8f) {
        if (Mathf.Abs(Mathf.Sin(a)) < 0.35f && Mathf.Cos(a) > 0) continue; // проём с дороги
        WorldGen.Box(w, 0.16f, 1.2f, 0.16f, WorldGen.FenceM, Mathf.Cos(a) * PenR, 0.6f, PenZ + Mathf.Sin(a) * PenR);
      }
    }

    // ================= деревня с развилкой =================

    static void Village(Transform w, int i, Seed rnd, float z0) {
      float side = rnd.Chance(0.5f) ? -1 : 1;
      float cz = z0 - 30f;                     // ветка у северной части чанка
      float cx = side * 128f;                  // центр деревни в 128 м от дороги
      // ветка-дорога от главной к деревне (вдоль X, без поворота плоскости)
      WorldGen.Plane(w, 140, 6, WorldGen.RoadM, side * 70f, 0.02f, cz);
      Obstacles.AddNatureBlock(Mathf.Min(0f, side * 140f), Mathf.Max(0f, side * 140f), cz - 3f, cz + 3f, i);
      // название деревни по сиду чанка
      string name = VillageNames[(int)((uint)(seed ^ (i * 7919)) % (uint)VillageNames.Length)];
      Sign(w, side * 6.5f, cz + 6, name, i);
      // дома вокруг центра
      int houses = rnd.Int(5, 8);
      for (int h = 0; h < houses; h++) {
        float a = (float)h / houses * Mathf.PI * 2f + rnd.Range(-0.2f, 0.2f);
        float hx = cx + Mathf.Cos(a) * rnd.Range(12f, 22f);
        float hz = cz + Mathf.Sin(a) * rnd.Range(12f, 20f);
        if (Mathf.Abs(hz - cz) < 5) continue; // не перекрывать ветку
        Houses.Build(w, hx, hz, i);
      }
      // колодец в центре
      WorldGen.Box(w, 1.6f, 0.9f, 1.6f, WorldGen.Mat(new Color32(0x7a, 0x76, 0x70, 0xff)), cx, 0.45f, cz);
      WorldGen.Box(w, 0.2f, 2.2f, 0.2f, WorldGen.PoleM, cx - 0.7f, 1.1f, cz);
      WorldGen.Box(w, 0.2f, 2.2f, 0.2f, WorldGen.PoleM, cx + 0.7f, 1.1f, cz);
      WorldGen.Box(w, 2.2f, 0.2f, 1.4f, WorldGen.RoofM, cx, 2.3f, cz);
      Obstacles.Add(cx - 0.9f, cx + 0.9f, cz - 0.9f, cz + 0.9f, i);
      // лут в деревнях
      for (int k = 0; k < 2; k++)
        Loot.AddChunk(w, cx + rnd.Range(-16f, 16f), cz + rnd.Range(-16f, 16f), i);
      // заметка у знака — деревня шепчет
      AddNote(w, side * 8f, cz + 2, i, name);
      // волки рядом с деревней — чаще, чем на дороге
      if (rnd.Chance(0.7f))
        Wolf.SpawnPack(w, cx + rnd.Range(-10f, 10f), cz + rnd.Range(-14f, 14f), rnd.Int(2, 4), i);
    }

    /** Знак: спереди чистое название, сзади то же, перечёркнутое красным. */
    static void Sign(Transform w, float x, float z, string name, int chunk) {
      foreach (var px in new[] { -2.9f, 2.9f }) {
        WorldGen.Box(w, 0.18f, 2.9f, 0.18f, WorldGen.PoleM, x + px, 1.45f, z);
        Obstacles.Add(x + px - 0.15f, x + px + 0.15f, z - 0.15f, z + 0.15f, chunk);
      }
      // лицевая сторона (на север, к идущему игроку)
      var front = GameObject.CreatePrimitive(PrimitiveType.Quad);
      front.transform.SetParent(w, false);
      front.transform.localScale = new Vector3(7, 1.9f, 1);
      front.transform.localPosition = new Vector3(x, 2.6f, z + 0.05f);
      front.GetComponent<Renderer>().sharedMaterial = WorldGen.SignM;
      front.isStatic = true;
      Text3D(w, name, x, 2.6f, z + 0.09f, 0);
      // оборот: то же название, перечёркнутое красной полосой
      var back = GameObject.CreatePrimitive(PrimitiveType.Quad);
      back.transform.SetParent(w, false);
      back.transform.localScale = new Vector3(7, 1.9f, 1);
      back.transform.localPosition = new Vector3(x, 2.6f, z - 0.05f);
      back.transform.localRotation = Quaternion.Euler(0, 180, 0);
      back.GetComponent<Renderer>().sharedMaterial = WorldGen.SignM;
      back.isStatic = true;
      Text3D(w, name, x, 2.6f, z - 0.09f, 180);
      var stripe = WorldGen.Box(w, 8.4f, 0.3f, 0.03f, WorldGen.SignRedM, x, 2.6f, z - 0.1f);
      stripe.transform.localRotation = Quaternion.Euler(0, 0, 18);
    }

    static void Text3D(Transform w, string s, float x, float y, float z, float yaw) {
      var go = new GameObject("~signText");
      go.transform.SetParent(w, false);
      go.transform.localPosition = new Vector3(x, y, z);
      go.transform.localRotation = Quaternion.Euler(0, yaw, 0);
      var t = go.AddComponent<TextMesh>();
      t.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
      t.text = s;
      t.fontSize = 64;
      t.characterSize = 0.028f;
      t.anchor = TextAnchor.MiddleCenter;
      t.alignment = TextAlignment.Center;
      t.color = Color.black;
    }

    /** Заметка: светящийся лист, читается по E. */
    static void AddNote(Transform w, float x, float z, int chunk, string village) {
      var go = new GameObject("~note");
      go.transform.SetParent(w, false);
      go.transform.localPosition = new Vector3(x, 0.5f, z);
      var b = WorldGen.Box(go.transform, 0.5f, 0.02f, 0.36f, WorldGen.NoteM, 0, 0, 0);
      b.GetComponent<Renderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
      string text = "Деревня " + village + ". " + NoteTexts[(int)((uint)(chunk * 31 + 7) % (uint)NoteTexts.Length)];
      bool read = readNotes.Contains(chunk);
      Notes.Add(new Note { X = x, Z = z, Go = go, Text = text, Chunk = chunk, Read = read });
      if (read) go.SetActive(false);
    }

    /** Прочитанная заметка больше не показывается, даже если чанк выгрузили. */
    public static void MarkNoteRead(Note n) {
      if (n == null || n.Read) return;
      n.Read = true;
      readNotes.Add(n.Chunk);
      if (n.Go != null) n.Go.SetActive(false);
    }

    /** Ближайшая непрочитанная заметка в радиусе 2. */
    public static Note NearNote() {
      Note near = null; float nd = 2.2f;
      foreach (var n in Notes) {
        if (n.Read) continue;
        float d = Mathf.Sqrt((n.X - Player.X) * (n.X - Player.X) + (n.Z - Player.Z) * (n.Z - Player.Z));
        if (d < nd) { nd = d; near = n; }
      }
      return near;
    }
  }
}

using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /** Ящики с лутом в стриминговых чанках: открытие по E рядом, содержимое открывателю.
      Id зависит от координат, поэтому кооп и повторная загрузка чанка не теряют состояние. */
  public static class Loot {
    public class Crate {
      public int Id, Chunk;
      public GameObject Go;
      public float X, Z;
      public bool Opened;
    }

    public static readonly List<Crate> All = new List<Crate>();
    static readonly HashSet<int> openedIds = new HashSet<int>();
    static Material OpenMat;

    public static int IdFor(float x, float z) {
      unchecked {
        int xi = Mathf.RoundToInt(x * 10f), zi = Mathf.RoundToInt(z * 10f);
        uint h = (uint)xi * 73856093u ^ (uint)zi * 19349663u;
        return (int)(h & 0x7fffffffu);
      }
    }

    public static Crate ById(int id) {
      foreach (var c in All) if (c.Id == id) return c;
      return null;
    }

    public static void AddChunk(Transform world, float x, float z, int chunk) {
      if (OpenMat == null) OpenMat = WorldGen.Mat(new Color32(0x3c, 0x3c, 0x40, 0xff));
      var crate = new Crate { Id = IdFor(x, z), Chunk = chunk, X = x, Z = z };
      crate.Opened = openedIds.Contains(crate.Id);
      var go = new GameObject("Crate");
      go.transform.SetParent(world, false);
      crate.Go = go;
      var m = WorldGen.Mat(new Color32(0x9a, 0x6a, 0x3a, 0xff));
      var edge = WorldGen.Mat(new Color32(0x6a, 0x48, 0x28, 0xff));
      WorldGen.Box(go.transform, 0.9f, 0.9f, 0.9f, m, 0, 0.45f, 0);
      WorldGen.Box(go.transform, 0.96f, 0.12f, 0.96f, edge, 0, 0.86f, 0);
      go.transform.position = new Vector3(x, 0, z);
      Obstacles.Add(x - 0.45f, x + 0.45f, z - 0.45f, z + 0.45f, chunk);
      All.Add(crate);
      if (crate.Opened) ApplyOpened(crate);
    }

    public static void DespawnChunk(int chunk) {
      for (int i = All.Count - 1; i >= 0; i--) {
        if (All[i].Chunk != chunk) continue;
        if (All[i].Go != null) UnityUtil.Destroy(All[i].Go);
        All.RemoveAt(i);
      }
    }

    public static void ClearAll() {
      foreach (var c in All) if (c.Go != null) UnityUtil.Destroy(c.Go);
      All.Clear();
      openedIds.Clear();
    }

    static void ApplyOpened(Crate c) {
      if (c.Go == null) return;
      foreach (var r in c.Go.GetComponentsInChildren<Renderer>())
        r.sharedMaterial = OpenMat;
      c.Go.transform.position = new Vector3(c.X, -0.25f, c.Z);
    }

    /** Маркировать ящик открытым, даже если его чанк сейчас не загружен. */
    public static void MarkOpened(int id) {
      openedIds.Add(id);
      var c = ById(id);
      if (c == null || c.Opened) return;
      c.Opened = true;
      ApplyOpened(c);
    }

    /** Содержимое: одинаковые веса с web-версией (genLoot), 2-4 стека. */
    public static List<string> GenContents(Seed rnd) {
      var res = new List<string>();
      int stacks = rnd.Int(2, 5);
      for (int i = 0; i < stacks; i++) {
        float roll = rnd.Next() * 100f;
        if (roll < 24) res.Add("scrap " + rnd.Int(4, 15));
        else if (roll < 44) res.Add("cloth " + rnd.Int(2, 9));
        else if (roll < 62) res.Add("food " + rnd.Int(1, 3));
        else if (roll < 78) res.Add("ammo " + rnd.Int(4, 11));
        else if (roll < 92) res.Add("money " + rnd.Int(10, 46));
        else res.Add("medkit 1");
      }
      return res;
    }

    static string RuName(string id) {
      switch (id) {
        case "scrap": return "металлолом";
        case "cloth": return "ткань";
        case "food": return "еда";
        case "ammo": return "патроны";
        case "money": return "деньги";
        default: return "аптечка";
      }
    }

    /** Ближайший закрытый ящик в радиусе 1.8. */
    public static Crate Near() {
      Crate near = null; float nd = 1.8f;
      foreach (var c in All) {
        if (c.Opened || c.Go == null) continue;
        float d = Mathf.Sqrt((c.X - Player.X) * (c.X - Player.X) + (c.Z - Player.Z) * (c.Z - Player.Z));
        if (d < nd) { nd = d; near = c; }
      }
      return near;
    }

    public static void OpenNear() {
      var c = Near();
      if (c == null) return;
      c.Opened = true;
      openedIds.Add(c.Id);
      var contents = GenContents(new Seed((uint)(c.X * 31f + c.Z * 7f + 3f)));
      var parts = new List<string>();
      foreach (var s in contents) {
        var kv = s.Split(' ');
        int n = int.Parse(kv[1]);
        switch (kv[0]) {
          case "scrap": Game.Scrap += n; break;
          case "cloth": Game.Cloth += n; break;
          case "food": Game.Food += n; break;
          case "ammo": Game.Ammo += n; break;
          case "money": Game.Money += n; break;
          case "medkit": Game.Medkits += n; break;
        }
        parts.Add(RuName(kv[0]) + " +" + n);
      }
      Hud.Float("Ящик: " + string.Join(", ", parts), "#ffd97a");
      Sfx.Select(); Sfx.Coin();
      ApplyOpened(c);
    }
  }
}

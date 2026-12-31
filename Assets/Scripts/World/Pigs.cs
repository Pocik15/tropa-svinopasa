using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /** Шесть свиней в бесконечном мире: бродят, идут за игроком (<5м), safe в загоне у фермы. */
  public static class Pigs {
    public const int Total = 6;
    public static readonly List<Pig> List = new List<Pig>();
    static bool Won;

    public class Pig {
      public int Id, Chunk;
      public GameObject Go;
      public float X, Z;
      public float Dir;
      public float WanderT;
      public bool Safe;
    }

    public static Pig ById(int id) {
      foreach (var p in List) if (p.Id == id) return p;
      return null;
    }

    /** Одна свинья в чанке; при повторной загрузке чанка дубликат не создаётся. */
    public static void AddPig(int idx, float x, float z) {
      if (idx < 0 || idx >= Total || ById(idx) != null) return;
      var go = MakePig();
      go.transform.SetParent(Streaming.DynRoot != null ? Streaming.DynRoot : null, false);
      var p = new Pig {
        Id = idx, Chunk = Streaming.ChunkOf(z), Go = go,
        X = x, Z = z, Dir = idx * 61f, WanderT = 1f + idx * 0.4f
      };
      List.Add(p);
      PlaceNew(p, p.Chunk, x, z);
    }

    static GameObject MakePig() {
      var root = new GameObject("Pig");
      var m = WorldGen.Mat(new Color32(0xe8, 0xa2, 0xa8, 0xff));
      var dark = WorldGen.Mat(new Color32(0xd4, 0x86, 0x8e, 0xff));
      WorldGen.Box(root.transform, 0.55f, 0.45f, 0.8f, m, 0, 0.42f, 0);
      WorldGen.Box(root.transform, 0.4f, 0.38f, 0.35f, m, 0, 0.52f, 0.5f);
      WorldGen.Box(root.transform, 0.16f, 0.12f, 0.08f, dark, 0, 0.5f, 0.7f);
      WorldGen.Box(root.transform, 0.1f, 0.1f, 0.05f, dark, -0.13f, 0.72f, 0.45f);
      WorldGen.Box(root.transform, 0.1f, 0.1f, 0.05f, dark, 0.13f, 0.72f, 0.45f);
      foreach (var lx in new[] { -0.18f, 0.18f })
        foreach (var lz in new[] { -0.25f, 0.25f })
          WorldGen.Box(root.transform, 0.12f, 0.2f, 0.12f, dark, lx, 0.1f, lz);
      return root;
    }

    static void Place(Pig p) {
      if (p.Go != null) p.Go.transform.position = new Vector3(p.X, 0, p.Z);
    }

    static void PlaceNew(Pig p, int chunk, float x, float z) {
      p.Chunk = chunk;
      p.X = x; p.Z = z;
      if (!Obstacles.Walkable(p.X, p.Z)) {
        p.X = 0;
        if (!Obstacles.Walkable(p.X, p.Z)) p.Z = Streaming.ChunkZ(chunk);
      }
      Place(p);
    }

    /** При выгрузке чанка живая свинья переносится в загруженный чанк вперёд. */
    public static void RelocateChunk(int chunk) {
      int target = Streaming.ChunkOf(Player.Z) + Streaming.Ahead;
      foreach (var p in List) {
        if (p.Chunk != chunk || p.Safe) continue;
        float x = Random.Range(-25f, 25f);
        float z = Streaming.ChunkZ(target) + Random.Range(-35f, 35f);
        PlaceNew(p, target, x, z);
      }
    }

    public static void ClearAll() {
      foreach (var p in List) if (p.Go != null) UnityUtil.Destroy(p.Go);
      List.Clear();
      Won = false;
    }

    public static int SafeCount() {
      int n = 0;
      foreach (var p in List) if (p.Safe) n++;
      return n;
    }

    public static void UpdateAll(float dt) {
      float px = Player.X, pz = Player.Z;
      foreach (var p in List) {
        if (p.Safe) continue;
        float dx = px - p.X, dz = pz - p.Z;
        float d = Mathf.Sqrt(dx * dx + dz * dz);
        if (d < 5f && d > 0.9f) {
          float sp = 2.2f * dt;
          float nx = p.X + dx / d * sp, nz = p.Z + dz / d * sp;
          if (Obstacles.Walkable(nx, p.Z)) p.X = nx;
          if (Obstacles.Walkable(p.X, nz)) p.Z = nz;
          p.Go.transform.rotation = Quaternion.Euler(0, Mathf.Atan2(dx, dz) * Mathf.Rad2Deg, 0);
        } else {
          p.WanderT -= dt;
          if (p.WanderT <= 0) { p.Dir = Random.Range(0f, 360f); p.WanderT = Random.Range(1f, 3f); }
          float a = p.Dir * Mathf.Deg2Rad;
          float nx = p.X + Mathf.Sin(a) * 0.8f * dt, nz = p.Z + Mathf.Cos(a) * 0.8f * dt;
          if (Obstacles.Walkable(nx, nz)) { p.X = nx; p.Z = nz; p.Go.transform.rotation = Quaternion.Euler(0, p.Dir, 0); }
          else p.WanderT = 0;
        }
        Place(p);
        p.Chunk = Streaming.ChunkOf(p.Z);
        if (Mathf.Sqrt(p.X * p.X + (p.Z - Streaming.PenZ) * (p.Z - Streaming.PenZ)) < Streaming.PenR) {
          p.Safe = true;
          p.Chunk = Streaming.ChunkOf(p.Z);
          p.Go.transform.rotation = Quaternion.identity;
          Sfx.Coin();
          Hud.Float("Свинья в загоне! " + SafeCount() + "/" + Total, "#8affa0");
          if (SafeCount() >= Total && !Won) {
            Won = true;
            Hud.Float("ПОБЕДА! Все свиньи в загоне!", "#ffd97a");
          }
        }
      }
    }
  }
}

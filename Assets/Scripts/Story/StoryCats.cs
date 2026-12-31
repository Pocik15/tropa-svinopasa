using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /**
   * Котики сюжета — порт кошачьей части src/world/ambient.ts
   * (addCat, feedNearestCat, CATS_GOAL) и раскладки addCat из levels.ts.
   * Кот — чиби из кубов: сидит, зелёные глаза, хвост трубой.
   * Кормление: ближайший кот в радиусе 2.2 (как в оригинале).
   * TryFeed только сообщает об успехе — счётчик ведёт вызывающая сторона
   * (Campaign.FeedCat делает Cats++ сам).
   */
  public static class StoryCats {
    /** Цель сюжета: столько котиков нужно накормить (CATS_GOAL = 10). */
    public static readonly int Goal = 10;

    /** Радиус кормления — как feedNearestCat(r = 2.2). */
    public const float FeedRadius = 2.2f;

    static readonly List<GameObject> cats = new List<GameObject>();
    static readonly List<int> fedLevel = new List<int>();
    static Seed rnd;

    /** Раскладка котиков по сцене (позиции — из вызовов addCat в levels.ts). Повторный вызов безопасен. */
    public static void Spawn(string scene) {
      Clear();
      rnd = new Seed(0xC0A7u);
      if (scene == "village") {
        Add(5f, -3f);
        Add(-6f, 3.5f);
      } else if (scene == "city") {
        Add(-2.6f, -8f);
        Add(2.8f, -44f);
        Add(-3.2f, -70f);
      } else if (scene == "market") {
        Add(4.5f, -26f);
        Add(-4.2f, -9.5f);
        Add(3.8f, -34f);
        Add(-3.5f, -50f);
      } else if (scene == "chase" || scene == "escape") {
        Add(2.7f, -20f);
      }
      // "ride" — котиков на дороге нет, как в оригинале
    }

    /** Покормить ближайшего кота в радиусе FeedRadius. true — накормлен (счётчик ведёт Campaign). */
    public static bool TryFeed(float px, float pz) {
      GameObject best = null;
      int bestIdx = -1;
      float bd = FeedRadius;
      for (int i = 0; i < cats.Count; i++) {
        var c = cats[i];
        if (c == null) continue;
        float dx = c.transform.position.x - px;
        float dz = c.transform.position.z - pz;
        float d = Mathf.Sqrt(dx * dx + dz * dz);
        if (d < bd) {
          bd = d;
          best = c;
          bestIdx = i;
        }
      }
      if (best == null) return false;
      // сытый кот подрастает (в оригинале — до 3 кормлений, +22% за раз)
      int lvl = fedLevel[bestIdx];
      if (lvl < 3) {
        fedLevel[bestIdx] = lvl + 1;
        best.transform.localScale = Vector3.one * (1f + (lvl + 1) * 0.22f);
      }
      return true;
    }

    static void Clear() {
      for (int i = 0; i < cats.Count; i++)
        if (cats[i] != null) UnityUtil.Destroy(cats[i]);
      cats.Clear();
      fedLevel.Clear();
    }

    /** Кот из кубов (порт addCat): тело, голова с ушами, глаза, хвост. */
    static void Add(float x, float z) {
      uint[] cols = { 0x2a2a2a, 0x6a5244, 0x8a8a90, 0xd8d0c0 };
      var colM = WorldGen.Mat(Hex(cols[rnd.Int(0, cols.Length)]));
      var g = new GameObject("~cat");
      g.transform.SetParent(StoryScenes.WorldRoot, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, rnd.Range(0f, 360f), 0f);
      WorldGen.Box(g.transform, 0.46f, 0.3f, 0.32f, colM, 0f, 0.2f, 0f, 0f, false);
      WorldGen.Box(g.transform, 0.24f, 0.24f, 0.24f, colM, 0.22f, 0.32f, 0f, 0f, false);
      foreach (float ez in new[] { -0.05f, 0.05f })
        WorldGen.Box(g.transform, 0.08f, 0.09f, 0.08f, colM, 0.2f, 0.46f, ez, 0f, false);
      foreach (float ez in new[] { -0.045f, 0.045f })
        WorldGen.Box(g.transform, 0.04f, 0.04f, 0.04f, WorldGen.Mat(Hex(0xd8e86a)), 0.32f, 0.35f, ez, 0f, false);
      var tail = WorldGen.Box(g.transform, 0.05f, 0.5f, 0.05f, colM, -0.28f, 0.38f, 0f, 0f, false);
      tail.transform.localRotation = Quaternion.Euler(0f, 0f, 23f);
      cats.Add(g);
      fedLevel.Add(0);
    }

    static Color32 Hex(uint hex) {
      return new Color32((byte)((hex >> 16) & 0xff), (byte)((hex >> 8) & 0xff), (byte)(hex & 0xff), 0xff);
    }
  }
}

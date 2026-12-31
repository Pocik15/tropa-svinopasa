using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /** Волки вместо людей: низкополигональная модель с процедурной шерстью,
      анимированные лапы/хвост/голова, ИИ стаи (бродят/гнались/кусают/убегают). */
  public static class Wolf {
    public class W {
      public GameObject Go;
      public Transform[] legs = new Transform[4];
      public Transform head, tail;
      public float X, Z, Yaw;
      public float Hp = 40;
      public int State;              // 0 бродит, 1 гнаться, 2 атака, 3 убегает, 4 труп
      public float Dir, StateT, BiteCd, HowlCd, AnimT, DeadT;
      public int Chunk;
      public float Phase;
      public bool Dead { get { return State == 4; } }
    }

    public static readonly List<W> All = new List<W>();
    static Material furM, furDarkM;

    /** Процедурная «шерсть»: серый шум 64x64, темнее на спине. */
    static Material Fur(bool dark) {
      if (dark && furDarkM != null) return furDarkM;
      if (!dark && furM != null) return furM;
      var tex = new Texture2D(64, 64, TextureFormat.RGB24, false);
      var r = new System.Random(7);
      for (int y = 0; y < 64; y++)
        for (int x = 0; x < 64; x++) {
          float n = 0.55f + (float)(r.NextDouble() - 0.5) * 0.4f;
          if (y < 16) n *= 0.8f; // спинка темнее
          byte v = (byte)(Mathf.Clamp01(n) * 150f);
          tex.SetPixel(x, y, new Color32(v, v, (byte)Mathf.Min(255, v * 11 / 10), 255));
        }
      tex.Apply();
      var m = new Material(Shader.Find("Legacy Shaders/Diffuse"));
      m.mainTexture = tex;
      if (dark) { furDarkM = m; return m; }
      furM = m; return m;
    }

    static GameObject Part(Transform parent, float sx, float sy, float sz, Material m,
        float x, float y, float z) {
      var b = WorldGen.Box(parent, sx, sy, sz, m, x, y, z);
      b.isStatic = false; // анимируемая часть — не должна батчиться
      return b;
    }

    /** Стая волков возле точки. */
    public static void SpawnPack(Transform w, float cx, float cz, int count, int chunk) {
      for (int k = 0; k < count; k++) {
        float a = k * 2.1f;
        Spawn(w, cx + Mathf.Cos(a) * (2 + k), cz + Mathf.Sin(a) * (2 + k), chunk);
      }
    }

    public static void Spawn(Transform w, float x, float z, int chunk) {
      // не спавним волка внутри стены/дерева: пытаемся сместить по кольцу
      if (!Obstacles.Walkable(x, z)) {
        bool found = false;
        for (int ring = 1; ring <= 4 && !found; ring++) {
          for (int k = 0; k < 8; k++) {
            float a = k * Mathf.PI / 4f;
            float nx = x + Mathf.Cos(a) * ring * 1.5f;
            float nz = z + Mathf.Sin(a) * ring * 1.5f;
            if (!Obstacles.Walkable(nx, nz)) continue;
            x = nx; z = nz; found = true; break;
          }
        }
        if (!found) return;
      }
      Obstacles.AddNatureBlock(x - 0.8f, x + 0.8f, z - 0.8f, z + 0.8f, chunk);
      var fur = Fur(false);
      var dark = Fur(true);
      var go = new GameObject("Wolf");
      go.transform.SetParent(w, false);
      var root = go.transform;
      // корпус
      Part(root, 0.44f, 0.5f, 1.15f, dark, 0, 0.66f, 0);
      Part(root, 0.5f, 0.55f, 0.45f, dark, 0, 0.68f, 0.45f);
      // голова на пивоте
      var head = new GameObject("head").transform;
      head.SetParent(root, false);
      head.localPosition = new Vector3(0, 0.95f, 0.72f);
      Part(head, 0.32f, 0.32f, 0.36f, fur, 0, 0, 0);
      Part(head, 0.14f, 0.13f, 0.3f, dark, 0, -0.06f, 0.3f);
      Part(head, 0.07f, 0.14f, 0.04f, dark, -0.09f, 0.22f, -0.05f);
      Part(head, 0.07f, 0.14f, 0.04f, dark, 0.09f, 0.22f, -0.05f);
      var eyeM = WorldGen.Mat(new Color32(0x1a, 0x14, 0x0a, 0xff));
      Part(head, 0.05f, 0.05f, 0.02f, eyeM, -0.1f, 0.04f, 0.18f);
      Part(head, 0.05f, 0.05f, 0.02f, eyeM, 0.1f, 0.04f, 0.18f);
      // лапы на пивотах сверху
      var legs = new Transform[4];
      int li = 0;
      foreach (var lx in new[] { -0.16f, 0.16f })
        foreach (var lz in new[] { -0.38f, 0.38f }) {
          var leg = new GameObject("leg").transform;
          leg.SetParent(root, false);
          leg.localPosition = new Vector3(lx, 0.62f, lz);
          Part(leg, 0.11f, 0.6f, 0.13f, dark, 0, -0.3f, 0);
          legs[li++] = leg;
        }
      // хвост
      var tail = new GameObject("tail").transform;
      tail.SetParent(root, false);
      tail.localPosition = new Vector3(0, 0.85f, -0.6f);
      tail.localRotation = Quaternion.Euler(35, 0, 0);
      Part(tail, 0.07f, 0.07f, 0.5f, fur, 0, 0, -0.22f);

      var wd = new W {
        Go = go, legs = legs, head = head, tail = tail,
        X = x, Z = z, Yaw = Random.Range(0f, 360f),
        State = 0, Dir = Random.Range(0f, 360f), StateT = Random.Range(1f, 3f),
        BiteCd = 0, HowlCd = Random.Range(2f, 8f), Phase = Random.Range(0f, 6.28f),
        Chunk = chunk
      };
      All.Add(wd);
      Place(wd);
    }

    static void Place(W wd) {
      wd.Go.transform.position = new Vector3(wd.X, 0, wd.Z);
      wd.Go.transform.rotation = Quaternion.Euler(0, wd.Yaw, 0);
    }

    public static void Hurt(W wd, float dmg) {
      if (wd.Dead) return;
      wd.Hp -= dmg;
      if (wd.Hp <= 0) {
        wd.State = 4;
        wd.DeadT = 0;
        Game.Money += 15 + Random.Range(0, 16);
        if (Random.value < 0.5f) Game.Food++;
        Hud.Float("Волк повержен!", "#ffd97a");
        Sfx.Coin();
        Hud.Refresh();
      } else if (wd.Hp < 12) {
        wd.State = 3; // ранен — убегает
        wd.StateT = 4;
      } else {
        wd.State = 1; // атаковали — отвечает
      }
    }

    public static void UpdateAll(float dt) {
      if (Coop.RemoteSim) return;
      for (int i = All.Count - 1; i >= 0; i--) {
        var wd = All[i];
        // труп: лежит 4 секунды и исчезает
        if (wd.Dead) {
          wd.DeadT += dt;
          wd.Go.transform.rotation = Quaternion.Euler(0, wd.Yaw, 92);
          wd.Go.transform.position = new Vector3(wd.X, -Mathf.Min(0.4f, wd.DeadT * 0.15f), wd.Z);
          if (wd.DeadT > 4) {
            if (wd.Go != null) UnityUtil.Destroy(wd.Go);
            All.RemoveAt(i);
          }
          continue;
        }
        float px = Player.X, pz = Player.Z;
        float dx = px - wd.X, dz = pz - wd.Z;
        float dist = Mathf.Sqrt(dx * dx + dz * dz);
        wd.BiteCd -= dt;
        wd.HowlCd -= dt;
        wd.StateT -= dt;

        // смена состояний
        if (wd.State == 3) { // убегает
          if (wd.StateT <= 0) wd.State = 0;
        } else if (dist < 24) {
          if (wd.State != 2) wd.State = 1;
          if (wd.HowlCd <= 0) { Sfx.Howl(); wd.HowlCd = 9 + Random.Range(0f, 6f); }
        } else if (dist > 34 && wd.State == 1) {
          wd.State = 0;
        }

        float speed = 0;
        float tx = wd.X, tz = wd.Z;
        if (wd.State == 1 || wd.State == 2) {
          // гнаться за игроком
          if (dist > 0.01f) { tx = wd.X + dx / dist * 5.6f * dt; tz = wd.Z + dz / dist * 5.6f * dt; }
          wd.Yaw = Mathf.Atan2(dx, dz) * Mathf.Rad2Deg;
          speed = 5.6f;
          if (dist < 1.7f && wd.State != 2) wd.State = 2;
          if (wd.State == 2) {
            if (dist > 2.3f) wd.State = 1;
            else if (wd.BiteCd <= 0) {
              wd.BiteCd = 1.2f;
              Game.Hp = Mathf.Max(0, Game.Hp - 10);
              Hud.Float("Волк укусил! -10 HP", "#ff8a8a");
              Sfx.Punch();
              // отталкивание игрока
              float kx = wd.X - dx / Mathf.Max(dist, 0.01f) * 1.2f;
              float kz = wd.Z - dz / Mathf.Max(dist, 0.01f) * 1.2f;
              if (Obstacles.Walkable(kx, Player.Z)) Player.X = kx;
              if (Obstacles.Walkable(Player.X, kz)) Player.Z = kz;
              Hud.Refresh();
            }
          }
        } else if (wd.State == 3) {
          // убегать от игрока
          if (dist > 0.01f) { tx = wd.X - dx / dist * 6.5f * dt; tz = wd.Z - dz / dist * 6.5f * dt; }
          wd.Yaw = Mathf.Atan2(-dx, -dz) * Mathf.Rad2Deg;
          speed = 6.5f;
        } else {
          // бродить
          if (wd.StateT <= 0) { wd.Dir = Random.Range(0f, 360f); wd.StateT = Random.Range(2f, 5f); }
          float a = wd.Dir * Mathf.Deg2Rad;
          tx = wd.X + Mathf.Sin(a) * 1.1f * dt;
          tz = wd.Z + Mathf.Cos(a) * 1.1f * dt;
          wd.Yaw = wd.Dir;
          speed = 1.1f;
        }
        if (Obstacles.Walkable(tx, wd.Z)) wd.X = tx;
        else if (wd.State == 0) wd.StateT = 0;
        if (Obstacles.Walkable(wd.X, tz)) wd.Z = tz;
        else if (wd.State == 0) wd.StateT = 0;

        Animate(wd, speed, dt);
        Place(wd);
      }
    }

    /** Анимация: лапы вразнобой, голова кивает, хвост виляет. */
    static void Animate(W wd, float speed, float dt) {
      wd.AnimT += dt * (2 + speed * 1.6f);
      float amp = speed > 0.2f ? 32f : 4f;
      for (int k = 0; k < 4; k++) {
        float phase = (k == 0 || k == 3) ? 0 : Mathf.PI;
        wd.legs[k].localRotation = Quaternion.Euler(
          Mathf.Sin(wd.AnimT * 4 + phase + wd.Phase) * amp, 0, 0);
      }
      wd.head.localRotation = Quaternion.Euler(Mathf.Sin(wd.AnimT * 2 + wd.Phase) * 6, 0, 0);
      wd.tail.localRotation = Quaternion.Euler(35 + Mathf.Sin(wd.AnimT * 3) * 10, 0,
        Mathf.Sin(wd.AnimT * 2) * 12);
    }

    public static void Clear() {
      foreach (var wd in All) if (wd.Go != null) UnityUtil.Destroy(wd.Go);
      All.Clear();
    }

    public static void DespawnChunk(int chunk) {
      for (int i = All.Count - 1; i >= 0; i--) {
        if (All[i].Chunk != chunk) continue;
        if (All[i].Go != null) UnityUtil.Destroy(All[i].Go);
        All.RemoveAt(i);
      }
    }
  }
}

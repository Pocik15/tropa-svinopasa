using UnityEngine;
using System.Collections.Generic;

namespace Tropa {
  /** Сцена «Погоня»: купцова охрана гонится по базару, игрок уходит бегом
   *  и оглушает преследователей мешками.
   *  Порт src/game/chase.ts (startChase, throwSack, updateChase).
   *  Движение игрока ведём по сохранённой позиции: кампания держит Frozen=false,
   *  поэтому шаг UpdatePlayer гасится нашим SetPos — остаётся бег 5.6 из оригинала. */
  public static class StoryChase {
    /** Преследователь. */
    class Bandit {
      public GameObject Go;  // модель (NpcFactory)
      public bool Down;      // оглушён мешком
    }

    /** Летящий мешок. */
    class Sack {
      public GameObject Go;  // мешок
      public Vector3 Vel;    // скорость, м/с
      public float Life;     // время жизни, сек
    }

    static bool active;      // сцена запущена
    static bool finished;    // переход/провал выполнен
    static bool won;         // все бандиты оглушены, финальный диалог запущен
    static float winT;       // таймер после победы, сек
    static float throwCd;    // кулдаун броска, сек
    static int sacksLeft;    // мешков в запасе
    static float px, pz;     // наша копия позиции игрока (гасим шаг UpdatePlayer)
    static float myYaw;      // наша копия рыскания (гасим мышь UpdatePlayer)
    static readonly List<Bandit> bandits = new List<Bandit>();
    static readonly List<Sack> sacks = new List<Sack>();
    static GameObject chaseRoot;  // реквизит сцены: бандиты и мешки
    static GameObject handSack;   // мешок в руке

    static readonly Color32 Jacket = new Color32(0x8a, 0x2a, 0x2a, 0xff);
    static readonly Color32 Pants = new Color32(0x2b, 0x2b, 0x2b, 0xff);
    static readonly Color32 Skin = new Color32(0xe0, 0xb4, 0x8a, 0xff);
    static readonly Color32 SackColor = new Color32(0xb5, 0x9a, 0x6a, 0xff);

    /** Вход в сцену. Координатор зовёт при переходе в St.Chase (после ChaseBuild). */
    public static void Begin() {
      active = true;
      finished = false;
      won = false;
      winT = 0f;
      throwCd = 0f;
      sacksLeft = 5;

      ClearProps();

      // охрана выскакивает за спиной (player.z + 8), как в startChase
      float spawnZ = Player.Z + 8f;
      float[] xs = new float[] { -1.6f, 0f, 1.6f };
      for (int i = 0; i < xs.Length; i++) {
        GameObject m = NpcFactory.Make(Jacket, Pants, Skin, false, 1);
        m.name = "~bandit" + i;
        m.transform.SetParent(Root().transform, false);
        m.transform.position = new Vector3(xs[i], 0f, spawnZ);
        Bandit b = new Bandit();
        b.Go = m;
        b.Down = false;
        bandits.Add(b);
      }

      // мешок в руке (вид снизу справа)
      handSack = MakeSack(Root().transform, 1.4f);

      // стартовая точка погони (в оригинале player.z = -16)
      px = 0f;
      pz = -16f;
      myYaw = 0f;
      Player.SetPos(px, pz, myYaw);

      Campaign.Float("БЕГИ! Пробел — швырнуть мешок!", "#ffd97a");
    }

    /** Кадр сцены. Координатор зовёт каждый Update, пока нет оверлеев. */
    public static void Tick() {
      if (!active || finished) return;
      float dt = Time.deltaTime;

      if (Campaign.DialogOpen) return;

      throwCd = Mathf.Max(0f, throwCd - dt);

      // бег на WASD (5.6 м/с), взгляд мышью — как в updateChase
      myYaw -= Input.GetAxis("Mouse X") * 1.6f;
      float run = 5.6f * dt;
      float fx = -Mathf.Sin(myYaw);
      float fz = -Mathf.Cos(myYaw);
      float rx = -fz;
      float rz = fx;
      float mx = 0f;
      float mz = 0f;
      if (Input.GetKey(KeyCode.W)) { mx += fx * run; mz += fz * run; }
      if (Input.GetKey(KeyCode.S)) { mx -= fx * run * 0.6f; mz -= fz * run * 0.6f; }
      if (Input.GetKey(KeyCode.A)) { mx -= rx * run * 0.85f; mz -= rz * run * 0.85f; }
      if (Input.GetKey(KeyCode.D)) { mx += rx * run * 0.85f; mz += rz * run * 0.85f; }
      // коллизии с реквизитом (порт collideMove из movement.ts)
      if (mx != 0f && Obstacles.Walkable(px + mx, pz)) px += mx;
      if (mz != 0f && Obstacles.Walkable(px, pz + mz)) pz += mz;
      px = Mathf.Clamp(px, -12f, 12f);
      pz = Mathf.Clamp(pz, -70f, 4f);
      Player.SetPos(px, pz, myYaw);

      // охрана догоняет; поймал — провал (перезапуск делает координатор)
      int alive = 0;
      for (int i = 0; i < bandits.Count; i++) {
        Bandit b = bandits[i];
        if (b.Down) {
          FallDown(b.Go, dt);
          continue;
        }
        alive++;
        float dx = Player.X - b.Go.transform.position.x;
        float dz = Player.Z - b.Go.transform.position.z;
        float dist = Mathf.Max(0.001f, Mathf.Sqrt(dx * dx + dz * dz));
        float step = 4.4f * dt;
        Vector3 bp = b.Go.transform.position;
        bp.x += dx / dist * step;
        bp.z += dz / dist * step;
        b.Go.transform.position = bp;
        b.Go.transform.rotation = Quaternion.Euler(0f, (Mathf.Atan2(dx, dz) + Mathf.PI) * Mathf.Rad2Deg, 0f);
        if (dist < 1.5f) {
          finished = true;
          Campaign.Fail("ПОПАЛСЯ!",
            "Купцова охрана сцапала тебя. «Обещанного три года ждут» — но мешок обещали вернуть сразу!",
            delegate { Campaign.Next(Campaign.St.Chase); });
          return;
        }
      }

      // летящие мешки: гравитация 7, жизнь 2 с, попадание в радиусе 1.2
      for (int i = sacks.Count - 1; i >= 0; i--) {
        Sack s = sacks[i];
        s.Life -= dt;
        s.Vel.y -= 7f * dt;
        s.Go.transform.position += s.Vel * dt;
        s.Go.transform.Rotate(8f * Mathf.Rad2Deg * dt, 0f, 0f);
        if (s.Life > 0f) {
          for (int j = 0; j < bandits.Count; j++) {
            Bandit b = bandits[j];
            if (b.Down) continue;
            Vector3 to = new Vector3(b.Go.transform.position.x, 1f, b.Go.transform.position.z) - s.Go.transform.position;
            if (to.magnitude < 1.2f) {
              b.Down = true;
              s.Life = 0f;
              Campaign.Float("Оглушён мешком!", "#ffd97a");
              break;
            }
          }
        }
        if (s.Life <= 0f || s.Go.transform.position.y < 0.2f) {
          UnityUtil.Destroy(s.Go);
          sacks.RemoveAt(i);
        }
      }

      // бросок: пробел или ЛКМ
      if (Input.GetKeyDown(KeyCode.Space) || Input.GetMouseButtonDown(0)) ThrowSack();

      // победа: все оглушены — финальный диалог, затем побег
      if (alive == 0) {
        winT += dt;
        if (winT > 1.2f && !won) {
          won = true;
          Play(DialogsData.ChaseOutro);
          return;
        }
      }
      if (won && !Campaign.DialogOpen) {
        finished = true;
        ClearProps();
        Campaign.Next(Campaign.St.Escape);
        return;
      }

      UpdateHand();
      FollowCamera();
    }

    /** Бросок мешка по дуге в ближайшего живого бандита (порт throwSack). */
    static void ThrowSack() {
      if (throwCd > 0f || sacksLeft <= 0) return;
      throwCd = 0.4f;
      sacksLeft--;
      Vector3 from = new Vector3(Player.X, 1.4f, Player.Z + 0.4f);
      GameObject m = MakeSack(Root().transform, 1f);
      m.transform.position = from;
      Sack s = new Sack();
      s.Go = m;
      s.Life = 2f;
      // целится в ближайшего живого бандита позади
      Bandit target = null;
      float best = 1e9f;
      for (int i = 0; i < bandits.Count; i++) {
        Bandit b = bandits[i];
        if (b.Down) continue;
        float dx = b.Go.transform.position.x - Player.X;
        float dz = b.Go.transform.position.z - Player.Z;
        float d = Mathf.Sqrt(dx * dx + dz * dz);
        if (d < best) {
          best = d;
          target = b;
        }
      }
      if (target != null) {
        Vector3 to = new Vector3(target.Go.transform.position.x, 1.0f, target.Go.transform.position.z) - from;
        to.Normalize();
        s.Vel = to * 15f;
        s.Vel.y += 2.5f;
      } else {
        s.Vel = new Vector3(0f, 2.5f, 12f);
      }
      sacks.Add(s);
      Campaign.Float("Получай, мешком!", "#e8d0a0");
    }

    /** Мешок в руке: прячется, когда запас кончился. */
    static void UpdateHand() {
      if (handSack == null) return;
      handSack.SetActive(sacksLeft > 0);
      if (sacksLeft > 0) {
        float bob = Mathf.Sin(Time.time * 14f) * 0.03f;
        float yaw = myYaw;
        handSack.transform.position = new Vector3(
          px - Mathf.Sin(yaw) * 0.5f + Mathf.Cos(yaw) * 0.4f,
          1.2f + bob,
          pz - Mathf.Cos(yaw) * 0.5f - Mathf.Sin(yaw) * 0.4f);
        handSack.transform.rotation = Quaternion.Euler(0f, yaw * Mathf.Rad2Deg, 0f);
      }
    }

    /** Камера от первого лица (в оригинале camFromPlayer). */
    static void FollowCamera() {
      Camera cam = Camera.main;
      if (cam == null) return;
      cam.transform.position = new Vector3(px, 1.7f + Mathf.Sin(Time.time * 13f) * 0.035f, pz);
      float pitch = cam.transform.eulerAngles.x;
      cam.transform.rotation = Quaternion.Euler(pitch, myYaw * Mathf.Rad2Deg, 0f);
    }

    /** Падение оглушённого: заваливается на спину (в оригинале 4 рад/с). */
    static void FallDown(GameObject go, float dt) {
      Vector3 e = go.transform.rotation.eulerAngles;
      float rx = e.x > 180f ? e.x - 360f : e.x;
      rx = Mathf.Max(-83f, rx - 4f * Mathf.Rad2Deg * dt);
      Vector3 p = go.transform.position;
      p.y = Mathf.Max(-0.15f, p.y - 0.5f * dt);
      go.transform.rotation = Quaternion.Euler(rx, e.y, e.z);
      go.transform.position = p;
    }

    /** Мешок из кубов (в оригинале makeSackMesh: сфера 0.22, вытянута, 0xb59a6a). */
    static GameObject MakeSack(Transform parent, float scale) {
      GameObject m = GameObject.CreatePrimitive(PrimitiveType.Cube);
      m.name = "~sack";
      m.transform.SetParent(parent, false);
      m.transform.localScale = new Vector3(0.44f * scale, 0.55f * scale, 0.44f * scale);
      m.GetComponent<Renderer>().sharedMaterial = WorldGen.Mat(SackColor);
      UnityUtil.Destroy(m.GetComponent<Collider>());
      return m;
    }

    /** Ставит очередь реплик диалога (тексты — DialogsData). */
    static void Play(DialogLine[] lines) {
      for (int i = 0; i < lines.Length; i++) {
        Campaign.Dialog(lines[i].Who, lines[i].Text);
      }
    }

    static GameObject Root() {
      if (chaseRoot == null) chaseRoot = new GameObject("~StoryChase");
      return chaseRoot;
    }

    static void ClearProps() {
      if (chaseRoot != null) {
        UnityUtil.Destroy(chaseRoot);
        chaseRoot = null;
      }
      bandits.Clear();
      sacks.Clear();
      handSack = null;
    }
  }
}

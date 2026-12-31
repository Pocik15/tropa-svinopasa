using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /** Враги: типы, агр, замахи ближников, прицел стрелков (порт coopUpdateHost). */
  public class Enemy {
    public enum Kind { Brawler, Heavy, Thrower, Gunner, CivF, CivH }

    public int Id;
    public Kind Type;
    public GameObject G;
    public float X, Z, Yaw, Hp, MaxHp;
    public float HomeX, HomeZ;
    public bool Aggro, Dead;
    public float Cd, AtkT, Aim, Strike = -1f;
    int strikeTo = -1;
    float wt = 1f; // таймер блуждания

    public static readonly List<Enemy> All = new List<Enemy>();
    static int nextId;

    public bool Ranged { get { return Type == Kind.Gunner || Type == Kind.Thrower; } }

    public static void Spawn(Kind type, float x, float z, Seed rnd) {
      var cols = new[] {
        new Color32(0x3a, 0x3a, 0x44, 0xff), new Color32(0x4a, 0x2a, 0x2a, 0xff), new Color32(0x2a, 0x3a, 0x2a, 0xff)
      };
      bool civ = type == Kind.CivF || type == Kind.CivH;
      var g = NpcFactory.Make(
        civ ? new Color32(0x6a, 0x5a, 0x4a, 0xff) : cols[rnd.Int(0, 3)],
        new Color32(0x22, 0x20, 0x1e, 0xff),
        new Color32(0xe0, 0xb4, 0x8a, 0xff),
        type == Kind.Heavy,
        (type == Kind.Heavy || type == Kind.Gunner) ? 1 : 0);
      var held = new Dictionary<Kind, WeaponType?> {
        { Kind.Brawler, WeaponType.Knuckle }, { Kind.Heavy, WeaponType.Rebar },
        { Kind.Thrower, WeaponType.Brick }, { Kind.Gunner, WeaponType.Revolver },
        { Kind.CivF, null }, { Kind.CivH, WeaponType.Rebar }
      };
      if (held[type] != null) NpcFactory.AttachWeapon(g, held[type].Value);
      g.transform.position = new Vector3(x, 0, z);
      float hp = type == Kind.Brawler ? 30 : type == Kind.Heavy ? 55 : type == Kind.Thrower ? 30 : type == Kind.Gunner ? 40 : type == Kind.CivF ? 20 : 25;
      var e = new Enemy { Id = nextId++, Type = type, G = g, X = x, Z = z, Hp = hp, MaxHp = hp, HomeX = x, HomeZ = z };
      All.Add(e);
    }

    /** Охрана магазина: сразу агр на игрока. */
    public void AggroGuard() { Aggro = true; }

    public void Hurt(float dmg) {
      if (Dead) return;
      Hp -= dmg;
      if (Hp <= 0) {
        Dead = true;
        G.SetActive(false);
        // награда за убийство — личная
        if (Type != Kind.CivF) {
          int bounty = 10 + Random.Range(0, 20);
          Game.Money += bounty;
          Hud.Float("Враг повержен! +" + bounty + "р", "#ffd97a");
        } else Hud.Float("Враг повержен!", "#ffd97a");
      }
    }

    public static void UpdateAll(float dt) {
      foreach (var e in All) {
        if (e.Dead) continue;
        e.Update(dt);
      }
    }

    void Update(float dt) {
      Cd -= dt;
      // цель — ближайший игрок (пока один)
      float dx = Player.X - X, dz = Player.Z - Z;
      float d = Mathf.Sqrt(dx * dx + dz * dz);
      if (Type == Kind.CivF) {
        if (d < 15) Aggro = true; // испугался — убегает (бегство в следующей партии)
        return;
      }
      float aggroRange = Type == Kind.CivH ? 8f : 15f;
      if (!Aggro && d < aggroRange) Aggro = true;
      if (!Aggro) {
        // возврат домой / лёгкое блуждание
        float hx = HomeX - X, hz = HomeZ - Z;
        float hd = Mathf.Sqrt(hx * hx + hz * hz);
        if (hd > 1) Move(hx / hd * 0.8f * dt, hz / hd * 0.8f * dt);
        return;
      }

      float nd = Mathf.Max(d, 0.001f);
      Face(dx, dz);
      float mr = Type == Kind.Brawler ? 1.7f : Type == Kind.Heavy ? 2f : Type == Kind.Thrower ? 12f : Type == Kind.Gunner ? 26f : 1.6f;
      float stop = Ranged ? 6f : mr + 0.9f;
      if (d > stop) {
        float sp = Type == Kind.Heavy ? 1.9f : 2.3f;
        Move(dx / nd * sp * dt, dz / nd * sp * dt);
        G.transform.position = new Vector3(X, Mathf.Abs(Mathf.Sin(Time.time * 5.2f)) * 0.05f, Z);
      } else if (Cd <= 0 && d <= mr + 1.2f && Strike < 0) {
        // начало атаки: замах, удар через 0.4-0.55 с — можно отпрыгнуть
        Cd = Type == Kind.Gunner ? 2.4f : Type == Kind.Thrower ? 2.8f : 1.1f;
        AtkT = 0;
        Strike = Type == Kind.Gunner ? 0.4f : Type == Kind.Thrower ? 0.55f : 0.5f;
        strikeTo = 0;
      }
      if (Strike >= 0) {
        Strike -= dt;
        if (Strike < 0) {
          Strike = -1;
          if (d <= mr + 2.2f) {
            if (Type == Kind.Gunner) Shoot();
            else if (Type == Kind.Thrower) ThrowBrick();
            else Game.Hp = Mathf.Max(0, Game.Hp - (6 + Random.Range(0, 6)));
            Hud.Refresh();
          }
        }
      }
    }

    void Move(float mx, float mz) {
      if (Obstacles.Walkable(X + mx, Z)) X += mx;
      if (Obstacles.Walkable(X, Z + mz)) Z += mz;
      G.transform.position = new Vector3(X, G.transform.position.y, Z);
    }

    void Face(float dx, float dz) {
      Yaw = Mathf.Atan2(dx, dz) * Mathf.Rad2Deg + 180f;
      G.transform.rotation = Quaternion.Euler(0, Yaw, 0);
    }

    void Shoot() {
      Sfx.Shot();
      // трассер
      var from = G.transform.position + new Vector3(0, 1.3f, 0);
      var to = new Vector3(Player.X, Player.Y, Player.Z);
      var line = new GameObject("~tracer").AddComponent<LineRenderer>();
      line.positionCount = 2;
      line.SetPosition(0, from);
      line.SetPosition(1, to);
      line.startWidth = 0.03f; line.endWidth = 0.03f;
      line.material = WorldGen.Mat(new Color32(0xff, 0xd0, 0x80, 0xff));
      Game.I.StartCoroutine(FadeTracer(line.gameObject));
      if (Random.value < 0.65f) {
        Game.Hp = Mathf.Max(0, Game.Hp - 9);
        Hud.Refresh();
      }
    }

    static System.Collections.IEnumerator FadeTracer(GameObject go) {
      yield return new WaitForSeconds(0.09f);
      UnityUtil.Destroy(go);
    }

    void ThrowBrick() {
      var b = GameObject.CreatePrimitive(PrimitiveType.Cube);
      UnityUtil.Destroy(b.GetComponent<Collider>());
      b.transform.localScale = new Vector3(0.16f, 0.1f, 0.26f);
      b.GetComponent<Renderer>().sharedMaterial = WorldGen.Mat(new Color32(0xb0, 0x50, 0x38, 0xff));
      b.transform.position = new Vector3(X, 1.3f, Z);
      var dx = Player.X - X;
      var dz = Player.Z - Z;
      float dd = Mathf.Sqrt(dx * dx + dz * dz);
      if (dd < 0.01f) dd = 1;
      Game.I.StartCoroutine(FlyBrick(b, dx / dd * 9f, 4f, dz / dd * 9f));
    }

    static System.Collections.IEnumerator FlyBrick(GameObject b, float vx, float vy, float vz) {
      float t = 2f;
      while (t > 0 && b != null) {
        float dt = Time.deltaTime;
        t -= dt;
        vy -= 11f * dt;
        b.transform.position += new Vector3(vx * dt, vy * dt, vz * dt);
        b.transform.rotation *= Quaternion.Euler(dt * 300f, 0, 0);
        if (b.transform.position.y <= 0.08f) break;
        yield return null;
      }
      // урон при падении рядом с игроком
      if (b != null) {
        float d = Mathf.Sqrt(
          (b.transform.position.x - Player.X) * (b.transform.position.x - Player.X) +
          (b.transform.position.z - Player.Z) * (b.transform.position.z - Player.Z));
        if (d < 1.6f) { Game.Hp = Mathf.Max(0, Game.Hp - 8); Hud.Refresh(); }
        UnityUtil.Destroy(b);
      }
    }

    /** Позы: прицел стрелков / цикл замаха ближников (каждый кадр). */
    public void Pose(float dt) {
      var ud = G.GetComponent<NpcArms>();
      if (ud == null) return;
      var ra = ud.Arms[1];
      var la = ud.Arms[0];
      float d = Mathf.Sqrt((Player.X - X) * (Player.X - X) + (Player.Z - Z) * (Player.Z - Z));
      if (Ranged) {
        float want = Aggro && d < 30 ? 1f : 0f;
        Aim += (want - Aim) * Mathf.Min(1f, 6f * dt);
        ra.localRotation = Quaternion.Euler(-86f * Aim, 0, 35f * Aim);
        la.localRotation = Quaternion.Euler(-63f * Aim, 0, -20f * Aim);
      } else {
        if (Aggro && d < 3f) {
          AtkT += dt;
          float cycle = Type == Kind.Heavy ? 1.25f : 1.1f;
          float ph = (AtkT % cycle) / cycle;
          float rot;
          if (ph < 0.4f) rot = 57f * (ph / 0.4f);
          else if (ph < 0.55f) rot = 57f - ((ph - 0.4f) / 0.15f) * 149f;
          else rot = -92f * (1f - (ph - 0.55f) / 0.45f);
          ra.localRotation = Quaternion.Euler(rot, 0, 0);
        } else {
          AtkT = 0;
          ra.localRotation = Quaternion.Slerp(ra.localRotation, Quaternion.identity, Mathf.Min(1f, 8f * dt));
        }
      }
    }
  }
}

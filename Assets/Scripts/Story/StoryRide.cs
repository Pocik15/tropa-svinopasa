using UnityEngine;
using System.Collections.Generic;

namespace Tropa {
  /** Сцена «Поездка»: телега катится по тракту, выбоины выбрасывают свиней из кузова,
   *  у городских ворот — диалог и переход в город.
   *  Порт src/game/ride.ts (updateRide, losePig). Ямы и поговорку дороги ставит
   *  строитель сцены (StoryScenes.RideHoles / SayingStones) — механика их потребляет. */
  public static class StoryRide {
    static bool active;        // сцена запущена
    static bool finished;      // переход выполнен — Tick больше ничего не делает
    static bool gateQueued;    // диалог у ворот уже запущен
    static float speed = 1.2f; // текущая скорость телеги, м/с
    static float hitCd;        // кулдаун потери свиньи, сек
    static float squashT;      // таймер «сплющивания» кузова, сек
    static float shakeT;       // таймер тряски камеры, сек
    static float cartYaw;      // курс телеги, радианы
    static readonly List<bool> holeHit = new List<bool>(); // параллельно StoryScenes.RideHoles

    /** Вход в сцены. Координатор зовёт при переходе в St.Ride (после RideBuild). */
    public static void Begin() {
      active = true;
      finished = false;
      gateQueued = false;
      speed = 1.2f;
      hitCd = 0f;
      squashT = 0f;
      shakeT = 0f;

      // курс телеги — как её поставил строитель сцены
      cartYaw = 0f;
      if (StoryScenes.Cart != null) {
        float a = StoryScenes.Cart.transform.eulerAngles.y * Mathf.Deg2Rad;
        if (a > Mathf.PI) a -= Mathf.PI * 2f;
        cartYaw = a;
      }

      // флаги «яма уже трясла» — по числу ям строителя
      holeHit.Clear();
      for (int i = 0; i < StoryScenes.RideHoles.Count; i++) holeHit.Add(false);
    }

    /** Кадр сцены. Координатор зовёт каждый Update, пока нет оверлеев. */
    public static void Tick() {
      if (!active || finished || StoryScenes.Cart == null) return;
      GameObject cart = StoryScenes.Cart;
      float dt = Time.deltaTime;

      // в диалоге/оверлее мир заморожен (в оригинале updateRide не зовётся при overlay)
      if (Campaign.DialogOpen) return;

      // руль: A — влево, D — вправо, мышь — доворот (1.3 рад/с, как в оригинале)
      if (Input.GetKey(KeyCode.A)) cartYaw += 1.3f * dt;
      if (Input.GetKey(KeyCode.D)) cartYaw -= 1.3f * dt;
      cartYaw -= Input.GetAxis("Mouse X") * 1.0f;

      // скорость: W — галоп 5.2, S — шаг 0.4, без клавиш — трусца 1.4
      float target = Input.GetKey(KeyCode.W) ? 5.2f : (Input.GetKey(KeyCode.S) ? 0.4f : 1.4f);
      speed += (target - speed) * Mathf.Min(1f, 2.5f * dt);

      float fx = -Mathf.Sin(cartYaw);
      float fz = -Mathf.Cos(cartYaw);
      Vector3 pos = cart.transform.position;
      pos.x = Mathf.Clamp(pos.x + fx * speed * dt, -3.7f, 3.7f);
      pos.z += fz * speed * dt;
      cart.transform.position = pos;
      cart.transform.rotation = Quaternion.Euler(0f, cartYaw * Mathf.Rad2Deg, 0f);

      // игрок едет на козлах: позиция и курс телеги (движение сам замораживаем snap'ом)
      Player.SetPos(pos.x, pos.z - 0.5f, cartYaw);

      // выбоины: попадание — потеря свиньи (не чаще раза в 0.8 с), как в ride.ts
      hitCd -= dt;
      for (int i = 0; i < StoryScenes.RideHoles.Count && i < holeHit.Count; i++) {
        if (holeHit[i]) continue;
        Vector2 h = StoryScenes.RideHoles[i];
        if (Mathf.Abs(pos.x - h.x) < 1.0f && Mathf.Abs(pos.z - h.y) < 1.0f) {
          holeHit[i] = true;
          if (hitCd <= 0f) {
            hitCd = 0.8f;
            LosePig();
          }
        }
      }

      // сплющивание кузова после удара
      if (squashT > 0f) {
        squashT = Mathf.Max(0f, squashT - dt);
        float k = squashT / 0.22f;
        cart.transform.localScale = new Vector3(1f + 0.12f * k, 1f - 0.18f * k, 1f + 0.12f * k);
      } else {
        cart.transform.localScale = Vector3.one;
      }

      // поговорка дороги собирается кубом кампании (Campaign.SpawnSaying/SayingsTick)

      // подъезд к воротам города: диалог, после него — переход в город
      if (pos.z < -292f && !gateQueued) {
        gateQueued = true;
        Play(DialogsData.CityGates);
        return;
      }
      if (gateQueued && !Campaign.DialogOpen) {
        finished = true;
        Campaign.Next(Campaign.St.City);
        return;
      }

      FollowCamera(cart, dt);
    }

    /** Потеря свиньи из кузова (порт losePig из ride.ts). */
    static void LosePig() {
      if (Campaign.Pigs > 1) {
        Campaign.Pigs--;
        Campaign.Float("ХРЮ! −1 свинья", "#ff9aa8");
        List<GameObject> pigs = StoryScenes.ScenePigs;
        if (pigs != null && pigs.Count > 0) {
          GameObject p = pigs[pigs.Count - 1];
          pigs.RemoveAt(pigs.Count - 1);
          if (p != null) UnityUtil.Destroy(p);
        }
      } else {
        Campaign.Float("Ух! Едва удержал!", "#ffe08a");
      }
      shakeT = 0.4f;
      squashT = 0.22f;
    }

    /** Камера на козлах за Рыжухой + тряска после потери свиньи. */
    static void FollowCamera(GameObject cart, float dt) {
      Camera cam = Camera.main;
      if (cam == null) return;
      shakeT = Mathf.Max(0f, shakeT - dt);
      float fx = -Mathf.Sin(cartYaw);
      float fz = -Mathf.Cos(cartYaw);
      Vector3 p = cart.transform.position;
      cam.transform.position = new Vector3(
        p.x - fx * 0.5f + (Random.value - 0.5f) * shakeT * 1.6f,
        1.95f + (Random.value - 0.5f) * shakeT * 1.2f,
        p.z - fz * 0.5f);
      float pitch = cam.transform.eulerAngles.x;
      cam.transform.rotation = Quaternion.Euler(pitch, cartYaw * Mathf.Rad2Deg, 0f);
    }

    /** Ставит очередь реплик диалога (тексты — DialogsData). */
    static void Play(DialogLine[] lines) {
      for (int i = 0; i < lines.Length; i++) {
        Campaign.Dialog(lines[i].Who, lines[i].Text);
      }
    }
  }
}

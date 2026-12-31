using UnityEngine;

namespace Tropa {
  /** Модель оружия от первого лица (порт makeHandModel + замах). */
  public static class HandModel {
    static Transform held;
    static Camera cam;

    public static void Build(Camera c) {
      cam = c;
      if (held != null) UnityUtil.Destroy(held.gameObject);
      var root = new GameObject("~Hand").transform;
      var m = WorldGen.Mat(new Color32(0xe0, 0xb4, 0x8a, 0xff));
      var w = Player.CurW;
      if (w == WeaponType.Fist) {
        WorldGen.Box(root, 0.11f, 0.09f, 0.14f, m, 0, 0, 0);
        for (int fi = 0; fi < 4; fi++)
          WorldGen.Box(root, 0.022f, 0.035f, 0.08f, m, -0.039f + fi * 0.026f, 0.025f, -0.10f);
        WorldGen.Box(root, 0.035f, 0.04f, 0.07f, m, 0.07f, -0.01f, -0.02f);
      } else if (w == WeaponType.Knuckle) {
        WorldGen.Box(root, 0.12f, 0.12f, 0.16f, WorldGen.Mat(new Color32(0xb8, 0xb8, 0xc0, 0xff)), 0, 0, 0);
      } else if (w == WeaponType.Rebar) {
        WorldGen.Box(root, 0.05f, 0.05f, 0.9f, WorldGen.Mat(new Color32(0x8a, 0x6a, 0x5a, 0xff)), 0, 0.05f, -0.25f);
      } else if (w == WeaponType.Brick) {
        WorldGen.Box(root, 0.16f, 0.09f, 0.26f, WorldGen.Mat(new Color32(0xb0, 0x50, 0x38, 0xff)), 0, 0.02f, -0.2f);
      } else {
        var barrel = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
        barrel.transform.SetParent(root, false);
        barrel.transform.localScale = new Vector3(0.052f, 0.15f, 0.052f);
        barrel.transform.localPosition = new Vector3(0, 0.02f, -0.2f);
        barrel.transform.localRotation = Quaternion.Euler(90, 0, 0);
        barrel.GetComponent<Renderer>().sharedMaterial = WorldGen.Mat(new Color32(0x2a, 0x2a, 0x2e, 0xff));
        UnityUtil.Destroy(barrel.GetComponent<Collider>());
        WorldGen.Box(root, 0.05f, 0.12f, 0.06f, WorldGen.Mat(new Color32(0x4a, 0x34, 0x28, 0xff)), 0, -0.07f, -0.06f);
      }
      root.SetParent(cam.transform, false);
      root.localPosition = new Vector3(0.30f, -0.26f, 0.65f);
      root.localRotation = Quaternion.Euler(0, 180, 0);
      held = root;
    }

    /** Скрыть/показать руку (в главном меню руки нет). */
    public static void SetVisible(bool v) {
      if (held != null) held.gameObject.SetActive(v);
    }

    /** Замах: поворот модели + возврат. */
    public static void Swing() {
      if (held == null) return;
      held.localRotation = Quaternion.Euler(0, 180, 0) * Quaternion.Euler(-40, 0, 0);
      var h = held;
      // простой твин через хост-объект Game
      Game.I.StartCoroutine(ResetNext(h));
    }

    static System.Collections.IEnumerator ResetNext(Transform h) {
      yield return new WaitForSeconds(0.16f);
      if (h != null) h.localRotation = Quaternion.Euler(0, 180, 0);
    }
  }
}

using UnityEngine;

namespace Tropa {
  /** Чиби-человек из кубов (порт makeNPC): руки на пивотах, оружие в правой кисти. */
  public static class NpcFactory {
    public static GameObject Make(Color32 jacket, Color32 pants, Color32 skin, bool fat = false, int hat = 0) {
      var g = new GameObject("~npc");
      var jM = WorldGen.Mat(jacket);
      var pM = WorldGen.Mat(pants);
      var sM = WorldGen.Mat(skin);
      float f = fat ? 1.35f : 1f;

      WorldGen.Box(g.transform, 0.15f, 0.55f, 0.18f, pM, -0.11f, 0.28f, 0);
      WorldGen.Box(g.transform, 0.15f, 0.55f, 0.18f, pM, 0.11f, 0.28f, 0);
      WorldGen.Box(g.transform, 0.5f * f, 0.58f, 0.26f * f, jM, 0, 0.85f, 0);
      if (fat) {
        var belly = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        belly.transform.SetParent(g.transform, false);
        belly.transform.localScale = new Vector3(0.48f, 0.36f, 0.4f);
        belly.transform.localPosition = new Vector3(0, 0.72f, 0.08f);
        belly.GetComponent<Renderer>().sharedMaterial = jM;
        UnityUtil.Destroy(belly.GetComponent<Collider>());
      }
      // руки: пивоты в плечах
      var arms = new Transform[2];
      for (int i = 0; i < 2; i++) {
        float sx = i == 0 ? -1 : 1;
        var pivot = new GameObject("~arm" + i).transform;
        pivot.SetParent(g.transform, false);
        pivot.localPosition = new Vector3(sx * 0.32f * f, 1.08f, 0);
        WorldGen.Box(pivot, 0.13f, 0.5f, 0.15f, jM, 0, -0.25f, 0);
        WorldGen.Box(pivot, 0.11f, 0.11f, 0.12f, sM, 0, -0.55f, 0);
        arms[i] = pivot;
      }
      var ud = g.AddComponent<NpcArms>();
      ud.Arms = arms;
      // голова
      var head = GameObject.CreatePrimitive(PrimitiveType.Sphere);
      head.transform.SetParent(g.transform, false);
      head.transform.localScale = Vector3.one * 0.42f;
      head.transform.localPosition = new Vector3(0, 1.33f, 0);
      head.GetComponent<Renderer>().sharedMaterial = sM;
      UnityUtil.Destroy(head.GetComponent<Collider>());
      for (int i = 0; i < 2; i++) {
        var eye = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        eye.transform.SetParent(g.transform, false);
        eye.transform.localScale = Vector3.one * 0.06f;
        eye.transform.localPosition = new Vector3(i == 0 ? -0.075f : 0.075f, 1.37f, -0.185f);
        eye.GetComponent<Renderer>().sharedMaterial = WorldGen.Mat(new Color32(0x2a, 0x20, 0x18, 0xff));
        UnityUtil.Destroy(eye.GetComponent<Collider>());
      }
      if (hat == 1) WorldGen.Box(g.transform, 0.36f, 0.08f, 0.36f, WorldGen.Mat(new Color32(0x22, 0x22, 0x22, 0xff)), 0, 1.55f, 0);
      return g;
    }

    /** Оружие в правой руке: крепится к пивоту, смотрит вдоль руки (-Y). */
    public static void AttachWeapon(GameObject g, WeaponType w) {
      var ud = g.GetComponent<NpcArms>();
      if (ud == null || ud.Arms[1] == null) return;
      var p = ud.Arms[1];
      var held = new GameObject("~held").transform;
      held.SetParent(p, false);
      held.localPosition = new Vector3(0, -0.52f, 0.02f);
      if (w == WeaponType.Knuckle) {
        WorldGen.Box(held, 0.13f, 0.13f, 0.14f, WorldGen.Mat(new Color32(0xb8, 0xb8, 0xc0, 0xff)), 0, -0.05f, -0.02f);
      } else if (w == WeaponType.Rebar) {
        WorldGen.Box(held, 0.044f, 1.05f, 0.044f, WorldGen.Mat(new Color32(0x8a, 0x6a, 0x5a, 0xff)), 0, -0.5f, -0.05f);
      } else if (w == WeaponType.Brick) {
        WorldGen.Box(held, 0.16f, 0.09f, 0.26f, WorldGen.Mat(new Color32(0xb0, 0x50, 0x38, 0xff)), 0, -0.06f, -0.1f);
      } else {
        WorldGen.Box(held, 0.052f, 0.3f, 0.052f, WorldGen.Mat(new Color32(0x2a, 0x2a, 0x2e, 0xff)), 0, -0.18f, -0.03f);
        WorldGen.Box(held, 0.07f, 0.05f, 0.07f, WorldGen.Mat(new Color32(0x3a, 0x3a, 0x40, 0xff)), 0, -0.06f, -0.03f);
        WorldGen.Box(held, 0.045f, 0.13f, 0.06f, WorldGen.Mat(new Color32(0x4a, 0x34, 0x28, 0xff)), 0, -0.02f, 0.04f);
      }
    }

    /** Обе руки вверх (ограбление кассы). */
    public static void HandsUp(GameObject g, bool up) {
      var ud = g.GetComponent<NpcArms>();
      if (ud == null) return;
      ud.Arms[0].localRotation = Quaternion.Euler(0, 0, up ? -163f : 0);
      ud.Arms[1].localRotation = Quaternion.Euler(0, 0, up ? 163f : 0);
    }
  }

  /** Хранит пивоты рук на GameObject. */
  public class NpcArms : MonoBehaviour {
    public Transform[] Arms;
  }
}

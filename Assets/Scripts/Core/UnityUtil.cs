using UnityEngine;

namespace Tropa {
  /** Объединяет уничтожение объектов для play mode и edit mode смоук-тестов. */
  public static class UnityUtil {
    public static void Destroy(UnityEngine.Object obj) {
      if (obj == null) return;
      if (Application.isPlaying) UnityEngine.Object.Destroy(obj);
      else UnityEngine.Object.DestroyImmediate(obj);
    }
  }
}

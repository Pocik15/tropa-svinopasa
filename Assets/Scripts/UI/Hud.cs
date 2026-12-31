using UnityEngine;

namespace Tropa {
  /** HUD из uGUI: полосы сил/еды, деньги/патроны, всплывающие тексты. */
  public static class Hud {
    static RectTransform hpBar, hungerBar;
    static TMProLikeText money, status;
    static Canvas canvas;
    static GameObject hudRoot;
    static TMProLikeText dbg;
    static bool dbgOn;
    static float floatT;
    const string Hint = "WASD/Shift — идти/бежать · ЛКМ — бить · E — действие/ящик/заметка · Q — еда · R — патроны · T — грабить · H — аптечка · K — колонка · Tab — инвентарь · 1-5 — оружие · Space — прыжок";

    public static void Build() {
      canvas = new GameObject("~Canvas").AddComponent<Canvas>();
      canvas.renderMode = RenderMode.ScreenSpaceOverlay;
      hudRoot = canvas.gameObject;
      var scaler = canvas.gameObject.AddComponent<UnityEngine.UI.CanvasScaler>();
      scaler.referenceResolution = new Vector2(1280, 720);

      hpBar = Bar(new Color32(0xd9, 0x53, 0x45, 0xff), 20, 690, 200, 14);
      hungerBar = Bar(new Color32(0xd9, 0xb3, 0x45, 0xff), 20, 666, 200, 14);
      money = Label(20, 620, 300, 30, 22, new Color32(0xf0, 0xe0, 0xb0, 0xff));
      status = Label(20, 20, 900, 26, 15, new Color32(0xff, 0xff, 0xff, 0xff));
      status.SetText(Hint);
      dbg = Label(300, 690, 700, 24, 15, new Color32(0xb0, 0xf0, 0xb0, 0xff));
      dbg.SetText("");
      EnsureEventSystem();
      Refresh();
    }

    /** EventSystem нужен всем uGUI-меню; не создаём дубликат при повторном вызове. */
    public static void EnsureEventSystem() {
      if (UnityEngine.EventSystems.EventSystem.current != null) return;
      var existing = GameObject.Find("~EventSystem");
      if (existing != null) {
        if (existing.GetComponent<UnityEngine.EventSystems.EventSystem>() == null)
          existing.AddComponent<UnityEngine.EventSystems.EventSystem>();
        if (existing.GetComponent<UnityEngine.EventSystems.StandaloneInputModule>() == null)
          existing.AddComponent<UnityEngine.EventSystems.StandaloneInputModule>();
        return;
      }
      var es = new GameObject("~EventSystem");
      es.AddComponent<UnityEngine.EventSystems.EventSystem>();
      es.AddComponent<UnityEngine.EventSystems.StandaloneInputModule>();
    }

    /** Скрыть/показать игровой HUD (в главном меню он не нужен). */
    public static void Show(bool on) {
      if (hudRoot != null) hudRoot.SetActive(on);
    }

    /** Отладочный экран (F3): координаты, FPS, сид. */
    public static void ToggleDebug() {
      dbgOn = !dbgOn;
      if (!dbgOn && dbg != null) dbg.SetText("");
    }

    static RectTransform Bar(Color32 c, float x, float y, float w, float h) {
      var go = new GameObject("~bar");
      go.transform.SetParent(canvas.transform, false);
      var rt = go.AddComponent<RectTransform>();
      rt.anchorMin = new Vector2(0, 0); rt.anchorMax = new Vector2(0, 0);
      rt.pivot = new Vector2(0, 0);
      rt.anchoredPosition = new Vector2(x, y);
      rt.sizeDelta = new Vector2(w, h);
      var img = go.AddComponent<UnityEngine.UI.Image>();
      img.color = new Color32(30, 30, 30, 180);
      // внутренняя полоса
      var inner = new GameObject("~fill");
      inner.transform.SetParent(go.transform, false);
      var irt = inner.AddComponent<RectTransform>();
      irt.anchorMin = Vector2.zero; irt.anchorMax = Vector2.zero;
      irt.pivot = new Vector2(0, 0);
      irt.anchoredPosition = new Vector2(1, 1);
      irt.sizeDelta = new Vector2(w - 2, h - 2);
      var ii = inner.AddComponent<UnityEngine.UI.Image>();
      ii.color = c;
      return irt;
    }

    static TMProLikeText Label(float x, float y, float w, float h, int size, Color32 c) {
      var go = new GameObject("~label");
      go.transform.SetParent(canvas.transform, false);
      var rt = go.AddComponent<RectTransform>();
      rt.anchorMin = new Vector2(0, 0); rt.anchorMax = new Vector2(0, 0);
      rt.pivot = new Vector2(0, 0);
      rt.anchoredPosition = new Vector2(x, y);
      rt.sizeDelta = new Vector2(w, h);
      var t = go.AddComponent<UnityEngine.UI.Text>();
      t.color = c;
      t.fontSize = size;
      t.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
      t.alignment = TextAnchor.UpperLeft;
      t.horizontalOverflow = HorizontalWrapMode.Overflow;
      return new TMProLikeText(t);
    }

    public static void Refresh() {
      if (hpBar == null) return;
      hpBar.sizeDelta = new Vector2(198f * Mathf.Clamp01(Game.Hp / 100f), 12);
      hungerBar.sizeDelta = new Vector2(198f * Mathf.Clamp01(Game.Hunger / 100f), 12);
      money.SetText(((int)Game.Money) + "р   Еда: " + Game.Food + "   Патроны: " + Game.Ammo +
        "   Оружие: " + Player.WeaponNames[(int)Player.CurW] + "   Свиньи: " + Pigs.SafeCount() + "/" + Pigs.Total);
    }

    public static void Float(string msg, string color) {
      status.SetText(msg);
      floatT = 2.5f;
    }

    public static void Tick() {
      if (floatT > 0) {
        floatT -= Time.deltaTime;
        if (floatT <= 0) status.SetText(Hint);
      }
      if (dbgOn && dbg != null)
        dbg.SetText("X: " + Mathf.RoundToInt(Player.X) + "  Z: " + Mathf.RoundToInt(Player.Z) +
          "  FPS: " + Mathf.RoundToInt(1f / Mathf.Max(Time.unscaledDeltaTime, 0.0001f)) +
          "  сид: " + Game.WorldSeed + "  чанк: " + Streaming.ChunkOf(Player.Z) +
          "  fog: " + RenderSettings.fog + "/" + RenderSettings.fogMode + "/" + RenderSettings.fogDensity + "  |  F3 — скрыть");
      Refresh();
    }

    static GameObject pauseRoot;

  /** Меню паузы (ESC): затемнение, продолжить, выход. */
  public static void Pause(bool on) {
    EnsureEventSystem();
    if (pauseRoot == null) BuildPause();
    pauseRoot.SetActive(on);
  }

  static void BuildPause() {
    pauseRoot = new GameObject("~Pause");
    var c = pauseRoot.AddComponent<Canvas>();
    c.renderMode = RenderMode.ScreenSpaceOverlay;
    c.sortingOrder = 10;
    // без GraphicRaycaster канвас не участвует в кликах
    pauseRoot.AddComponent<UnityEngine.UI.GraphicRaycaster>();
    pauseRoot.AddComponent<UnityEngine.UI.CanvasScaler>().referenceResolution = new Vector2(1280, 720);
    pauseRoot.SetActive(false);

    var bg = new GameObject("~pausebg");
    bg.transform.SetParent(pauseRoot.transform, false);
    var brt = bg.AddComponent<RectTransform>();
    brt.anchorMin = Vector2.zero; brt.anchorMax = Vector2.one;
    brt.offsetMin = Vector2.zero; brt.offsetMax = Vector2.zero;
    bg.AddComponent<UnityEngine.UI.Image>().color = new Color32(10, 12, 18, 170);

    Txt(bg.transform, "ПАУЗА", 52, 0, 120, 600, 80, new Color32(240, 230, 200, 255));
    Txt(bg.transform, "ESC — продолжить", 20, 0, 72, 600, 30, new Color32(200, 200, 205, 255));
    Btn(bg.transform, "ПРОДОЛЖИТЬ", 20, () => Game.SetPaused(false));
    Btn(bg.transform, "НАСТРОЙКИ", -42, () => MainMenu.OpenSettings());
    Btn(bg.transform, "ВЫХОД ИЗ ИГРЫ", -104, () => Application.Quit());
  }

  static RectTransform CRect(Transform parent, float x, float y, float w, float h) {
    var go = new GameObject("~ui");
    go.transform.SetParent(parent, false);
    var rt = go.AddComponent<RectTransform>();
    rt.anchorMin = new Vector2(0.5f, 0.5f); rt.anchorMax = new Vector2(0.5f, 0.5f);
    rt.anchoredPosition = new Vector2(x, y);
    rt.sizeDelta = new Vector2(w, h);
    return rt;
  }

  static void Txt(Transform parent, string s, int size, float x, float y, float w, float h, Color32 col) {
    var rt = CRect(parent, x, y, w, h);
    var t = rt.gameObject.AddComponent<UnityEngine.UI.Text>();
    t.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    t.fontSize = size;
    t.alignment = TextAnchor.MiddleCenter;
    t.color = col;
    t.text = s;
  }

  static void Btn(Transform parent, string s, float y, UnityEngine.Events.UnityAction act) {
    var rt = CRect(parent, 0, y, 240, 46);
    rt.gameObject.AddComponent<UnityEngine.UI.Image>().color = new Color32(52, 58, 76, 235);
    var b = rt.gameObject.AddComponent<UnityEngine.UI.Button>();
    b.onClick.AddListener(act);
    // Text — только на дочернем объекте: один Graphic на объект
    var trt = CRect(rt, 0, 0, 240, 46);
    var t = trt.gameObject.AddComponent<UnityEngine.UI.Text>();
    t.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    t.fontSize = 20;
    t.alignment = TextAnchor.MiddleCenter;
    t.color = new Color32(240, 230, 200, 255);
    t.text = s;
  }

  /** Мини-обёртка, чтобы не тянуть using UnityEngine.UI везде. */
    class TMProLikeText {
      readonly UnityEngine.UI.Text t;
      public TMProLikeText(UnityEngine.UI.Text text) { t = text; }
      public void SetText(string s) { if (t != null) t.text = s; }
    }
  }
}

using UnityEngine;

namespace Tropa {
  /** Главное меню: соло / кооп / настройки. Строится из кода, мир крутится на фоне. */
  public static class MainMenu {
    static GameObject root;
    static GameObject mainPanel, coopPanel, settingsPanel;
    static UnityEngine.UI.Text noteT;   // строка статуса коопа
    static float orbitT;
    static string nameVal = "Свинопас", ipVal = "127.0.0.1";

    public static bool SettingsOpen { get; private set; }
    public static bool Visible { get; private set; }

    // ---------- построение ----------

    public static void Build() {
      if (root != null) return;
      Hud.EnsureEventSystem();
      root = new GameObject("~Menu");
      var c = root.AddComponent<Canvas>();
      c.renderMode = RenderMode.ScreenSpaceOverlay;
      c.sortingOrder = 20;
      root.AddComponent<UnityEngine.UI.GraphicRaycaster>();
      root.AddComponent<UnityEngine.UI.CanvasScaler>().referenceResolution = new Vector2(1280, 720);

      mainPanel = Panel();
      Label(mainPanel.transform, "ТРОПА СВИНОПАСА 3D", 54, 0, 170, 900, 80, new Color32(255, 244, 214, 255));
      Label(mainPanel.transform, "выбери режим", 22, 0, 118, 600, 34, new Color32(220, 220, 226, 255));
      Btn(mainPanel.transform, "СЮЖЕТ — СОЛО", 42, () => Game.StartStory());
      Btn(mainPanel.transform, "ОДИНОКАЯ ИГРА", -20, () => Game.StartSolo());
      Btn(mainPanel.transform, "ИГРАТЬ ПО СЕТИ", -82, () => { ShowPanel(coopPanel); });
      Btn(mainPanel.transform, "НАСТРОЙКИ", -144, () => OpenSettings());
      Btn(mainPanel.transform, "ВЫХОД", -206, () => Application.Quit());

      coopPanel = Panel();
      Label(coopPanel.transform, "ИГРА ПО СЕТИ", 44, 0, 200, 700, 60, new Color32(255, 244, 214, 255));
      Label(coopPanel.transform, "ИМЯ:", 20, -420, 120, 200, 30, new Color32(220, 220, 226, 255));
      InputField(coopPanel.transform, nameVal, 120, 80, v => nameVal = v);
      Label(coopPanel.transform, "IP СЕРВЕРА:", 20, -430, 50, 260, 30, new Color32(220, 220, 226, 255));
      InputField(coopPanel.transform, ipVal, 50, 80, v => ipVal = v);
      Label(coopPanel.transform, "хост создаёт сервер на порту 25565, друг вводит его IP", 17, 0, 8, 760, 26, new Color32(190, 190, 196, 255));
      Btn(coopPanel.transform, "СОЗДАТЬ СЕРВЕР (ХОСТ)", -50, () => Game.StartCoopHost(nameVal));
      Btn(coopPanel.transform, "ПОДКЛЮЧИТЬСЯ", -112, () => Game.StartCoopJoin(nameVal, ipVal));
      Btn(coopPanel.transform, "НАЗАД", -174, () => ShowPanel(mainPanel));
      var noteGo = CRect(coopPanel.transform, 0, -232, 700, 30);
      noteT = noteGo.gameObject.AddComponent<UnityEngine.UI.Text>();
      noteT.font = Font();
      noteT.fontSize = 18;
      noteT.alignment = TextAnchor.MiddleCenter;
      noteT.color = new Color32(255, 170, 150, 255);

      settingsPanel = Panel();
      Label(settingsPanel.transform, "НАСТРОЙКИ", 44, 0, 210, 700, 60, new Color32(255, 244, 214, 255));
      Label(settingsPanel.transform, "ЧУВСТВИТЕЛЬНОСТЬ МЫШИ", 20, 0, 128, 600, 30, new Color32(220, 220, 226, 255));
      Slider(settingsPanel.transform, Settings.MinSens, Settings.MaxSens, Settings.Sens, 70, v => {
        Settings.Sens = v; Settings.Save();
      });
      ToggleBtn(settingsPanel.transform, "ИНВЕРСИЯ Y: ", () => Settings.InvertY, v => { Settings.InvertY = v; Settings.Save(); }, -10);
      Label(settingsPanel.transform, "ГРОМКОСТЬ", 20, 0, -70, 600, 30, new Color32(220, 220, 226, 255));
      Slider(settingsPanel.transform, 0f, 1f, Settings.Volume, -118, v => {
        Settings.Volume = v; Settings.Apply(); Settings.Save();
      });
      ToggleBtn(settingsPanel.transform, "ПОЛНЫЙ ЭКРАН: ", () => Settings.Fullscreen, v => { Settings.Fullscreen = v; Settings.Apply(); Settings.Save(); }, -178);
      Btn(settingsPanel.transform, "НАЗАД", -240, () => CloseSettings());

      ShowMain();
      root.SetActive(true);
      Visible = true;
    }

    static GameObject Panel() {
      var p = new GameObject("~panel");
      p.transform.SetParent(root.transform, false);
      var rt = p.AddComponent<RectTransform>();
      rt.anchorMin = Vector2.zero; rt.anchorMax = Vector2.one;
      rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
      p.AddComponent<UnityEngine.UI.Image>().color = new Color32(8, 10, 16, 150);
      return p;
    }

    static void ShowPanel(GameObject panel) {
      mainPanel.SetActive(panel == mainPanel);
      coopPanel.SetActive(panel == coopPanel);
      settingsPanel.SetActive(panel == settingsPanel);
    }

    static void ShowMain() { ShowPanel(mainPanel); }

    public static void HideAll() {
      if (root != null) root.SetActive(false);
      Visible = false;
    }

    public static void Note(string s) { if (noteT != null) noteT.text = s; }

    // ---------- настройки ----------

    public static void OpenSettings() {
      if (root == null) return;
      Hud.Pause(false); // из паузы: спрятать панель паузы, чтобы не просвечивала
      root.SetActive(true);
      Visible = true;
      SettingsOpen = true;
      ShowPanel(settingsPanel);
    }

    public static void CloseSettings() {
      SettingsOpen = false;
      if (Game.Mode == Game.AppMode.Menu) ShowMain();
      else { HideAll(); Game.SetPaused(true); } // из паузы: вернуть меню паузы
    }

    // ---------- орбита камеры ----------

    public static void Tick(Camera cam, float dt) {
      if (!Visible || cam == null) return;
      orbitT += dt * 0.05f;
      var center = new Vector3(0f, 2.5f, -26f);
      cam.transform.position = center + new Vector3(Mathf.Sin(orbitT) * 30f, 13f, Mathf.Cos(orbitT) * 30f);
      cam.transform.rotation = Quaternion.LookRotation((center - cam.transform.position).normalized);
    }

    // ---------- UI-хелперы ----------

    static Font Font() { return Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); }

    static RectTransform CRect(Transform parent, float x, float y, float w, float h) {
      var go = new GameObject("~ui");
      go.transform.SetParent(parent, false);
      var rt = go.AddComponent<RectTransform>();
      rt.anchorMin = new Vector2(0.5f, 0.5f); rt.anchorMax = new Vector2(0.5f, 0.5f);
      rt.anchoredPosition = new Vector2(x, y);
      rt.sizeDelta = new Vector2(w, h);
      return rt;
    }

    static void Label(Transform parent, string s, int size, float x, float y, float w, float h, Color32 col) {
      var rt = CRect(parent, x, y, w, h);
      var t = rt.gameObject.AddComponent<UnityEngine.UI.Text>();
      t.font = Font();
      t.fontSize = size;
      t.alignment = TextAnchor.MiddleCenter;
      t.color = col;
      t.text = s;
    }

    static void Btn(Transform parent, string s, float y, UnityEngine.Events.UnityAction act) {
      var rt = CRect(parent, 0, y, 340, 52);
      rt.gameObject.AddComponent<UnityEngine.UI.Image>().color = new Color32(52, 58, 76, 235);
      var b = rt.gameObject.AddComponent<UnityEngine.UI.Button>();
      var colorsB = b.colors;
      colorsB.highlightedColor = new Color32(84, 94, 122, 255);
      colorsB.pressedColor = new Color32(40, 44, 58, 255);
      b.colors = colorsB;
      b.onClick.AddListener(act);
      var trt = CRect(rt, 0, 0, 340, 52);
      var t = trt.gameObject.AddComponent<UnityEngine.UI.Text>();
      t.font = Font();
      t.fontSize = 22;
      t.alignment = TextAnchor.MiddleCenter;
      t.color = new Color32(240, 230, 200, 255);
      t.text = s;
    }

    static void ToggleBtn(Transform parent, string prefix, System.Func<bool> get, System.Action<bool> set, float y) {
      var rt = CRect(parent, 0, y, 340, 46);
      rt.gameObject.AddComponent<UnityEngine.UI.Image>().color = new Color32(52, 58, 76, 235);
      var b = rt.gameObject.AddComponent<UnityEngine.UI.Button>();
      var trt = CRect(rt, 0, 0, 340, 46);
      var t = trt.gameObject.AddComponent<UnityEngine.UI.Text>();
      t.font = Font();
      t.fontSize = 20;
      t.alignment = TextAnchor.MiddleCenter;
      t.color = new Color32(240, 230, 200, 255);
      System.Action refresh = () => t.text = prefix + (get() ? "ВКЛ" : "ВЫКЛ");
      refresh();
      b.onClick.AddListener(() => { set(!get()); refresh(); });
    }

    static void Slider(Transform parent, float min, float max, float val, float y, System.Action<float> onChange) {
      var rt = CRect(parent, 0, y, 420, 28);
      rt.gameObject.AddComponent<UnityEngine.UI.Image>().color = new Color32(30, 33, 44, 235);
      var s = rt.gameObject.AddComponent<UnityEngine.UI.Slider>();
      s.minValue = min; s.maxValue = max; s.value = val;
      s.direction = UnityEngine.UI.Slider.Direction.LeftToRight;

      var fillGo = new GameObject("~fill");
      fillGo.transform.SetParent(rt, false);
      var frt = fillGo.AddComponent<RectTransform>();
      frt.anchorMin = new Vector2(0f, 0f); frt.anchorMax = new Vector2(0f, 1f);
      frt.sizeDelta = new Vector2(0, -4);
      frt.pivot = new Vector2(0.5f, 0.5f);
      fillGo.AddComponent<UnityEngine.UI.Image>().color = new Color32(120, 170, 120, 255);

      var hGo = new GameObject("~handle");
      hGo.transform.SetParent(rt, false);
      var hrt = hGo.AddComponent<RectTransform>();
      hrt.anchorMin = new Vector2(0f, 0f); hrt.anchorMax = new Vector2(0f, 1f);
      hrt.sizeDelta = new Vector2(16, 0);
      hGo.AddComponent<UnityEngine.UI.Image>().color = new Color32(240, 230, 200, 255);

      s.fillRect = frt;
      s.handleRect = hrt;
      s.targetGraphic = hGo.GetComponent<UnityEngine.UI.Image>();
      s.onValueChanged.AddListener(v => onChange(v));
    }

    static void InputField(Transform parent, string val, float y, float x, System.Action<string> onChange) {
      var rt = CRect(parent, x, y, 300, 40);
      var img = rt.gameObject.AddComponent<UnityEngine.UI.Image>();
      img.color = new Color32(22, 25, 34, 240);
      var field = rt.gameObject.AddComponent<UnityEngine.UI.InputField>();

      var trt = CRect(rt, 0, 0, 280, 40);
      trt.anchorMin = Vector2.zero; trt.anchorMax = Vector2.one;
      trt.offsetMin = new Vector2(10, 0); trt.offsetMax = new Vector2(-10, 0);
      var t = trt.gameObject.AddComponent<UnityEngine.UI.Text>();
      t.font = Font();
      t.fontSize = 19;
      t.alignment = TextAnchor.MiddleLeft;
      t.color = new Color32(240, 230, 200, 255);

      var prt = CRect(rt, 0, 0, 280, 40);
      prt.anchorMin = Vector2.zero; prt.anchorMax = Vector2.one;
      prt.offsetMin = new Vector2(10, 0); prt.offsetMax = new Vector2(-10, 0);
      var ph = prt.gameObject.AddComponent<UnityEngine.UI.Text>();
      ph.font = Font();
      ph.fontSize = 17;
      ph.alignment = TextAnchor.MiddleLeft;
      ph.color = new Color32(140, 140, 148, 255);
      ph.text = "...";

      field.textComponent = t;
      field.placeholder = ph;
      field.targetGraphic = img;
      field.text = val;
      field.onValueChanged.AddListener(v => onChange(v));
    }
  }
}

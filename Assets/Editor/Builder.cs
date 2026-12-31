using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Tropa.EditorTools {
  /** Смоук-тест мира из кода + сборка Win64. Запуск: -executeMethod Tropa.EditorTools.Builder.BuildAll */
  public static class Builder {
    public static void BuildAll() {
      IconSetup.Apply();

      // 1. сцена для билда (игра сама собирает мир на старте)
      if (!Directory.Exists("Assets/Scenes")) Directory.CreateDirectory("Assets/Scenes");
      if (!File.Exists("Assets/Scenes/Main.unity")) {
        var s = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        EditorSceneManager.SaveScene(s, "Assets/Scenes/Main.unity");
      }
      EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene("Assets/Scenes/Main.unity", true) };

      // 2. смоук: тот же путь, что RuntimeInitializeOnLoadMethod в игре
      try {
        Tropa.Game.Init();
        if (Tropa.Game.I == null) throw new Exception("Game.I == null после Init");
        var awake = typeof(Tropa.Game).GetMethod("Awake", BindingFlags.NonPublic | BindingFlags.Instance);
        if (awake == null) throw new Exception("Game.Awake не найден");
        awake.Invoke(Tropa.Game.I, null);
        Debug.Log("[Builder] SMOKE OK: wolves=" + Tropa.Wolf.All.Count + " pigs=" + Tropa.Pigs.List.Count + " loot=" + Tropa.Loot.All.Count + " shops=" + Tropa.Shops.All.Count + " notes=" + Tropa.Streaming.Notes.Count + " seed=" + Tropa.Game.WorldSeed);
      } catch (Exception e) {
        Debug.LogError("[Builder] SMOKE FAIL: " + e);
      }

      // 2b. смоук кампании: все сцены по очереди (строители StoryScenes + Begin механик)
      try {
        Tropa.Game.StartStory();
        var sts = new[] { Tropa.Campaign.St.Ride, Tropa.Campaign.St.City, Tropa.Campaign.St.Market, Tropa.Campaign.St.Chase, Tropa.Campaign.St.Escape };
        foreach (var st in sts) Tropa.Campaign.Next(st);
        int rootCount = UnityEngine.SceneManagement.SceneManager.GetActiveScene().rootCount;
        Debug.Log("[Builder] STORY SMOKE OK: all scenes built, roots=" + rootCount);
      } catch (Exception e) {
        Debug.LogError("[Builder] STORY SMOKE FAIL: " + e);
      }

      // 2c. смоук паузы: построение меню, EventSystem, выход из него
      try {
        Tropa.Hud.Pause(true);
        var esGo = UnityEngine.GameObject.Find("~EventSystem");
        bool es = esGo != null && esGo.GetComponent<UnityEngine.EventSystems.EventSystem>() != null;
        if (!es) throw new Exception("EventSystem не создан");
        Tropa.Hud.Pause(false);
        Tropa.Game.SetPaused(false);
        Debug.Log("[Builder] PAUSE SMOKE OK: eventSystem=" + es);
      } catch (Exception e) {
        Debug.LogError("[Builder] PAUSE SMOKE FAIL: " + e);
      }

      // 2d. смоук меню: старт соло из главного меню (после smoke кампании возвращаем открытый мир)
      try {
        Tropa.Campaign.State = Tropa.Campaign.St.None;
        Tropa.Player.SetPos(0, 4, 0);
        Tropa.Streaming.Init(Tropa.Game.WorldSeed);
        Tropa.MainMenu.Build();
        Tropa.Game.StartSolo();
        if (Tropa.Game.Mode != Tropa.Game.AppMode.Game) throw new Exception("Mode != Game после StartSolo");
        Debug.Log("[Builder] MENU SMOKE OK");
      } catch (Exception e) {
        Debug.LogError("[Builder] MENU SMOKE FAIL: " + e);
      }

      // 3. сборка Win64 (несмотря на провал смоука — ошибки видны в логе)
      try {
        var opts = new BuildPlayerOptions {
          scenes = new[] { "Assets/Scenes/Main.unity" },
          locationPathName = "D:/TropaUnity/Build/Win/TropaSvinopasa.exe",
          target = BuildTarget.StandaloneWindows64
        };
        var report = BuildPipeline.BuildPlayer(opts);
        if (report.summary.result != BuildResult.Succeeded) throw new Exception("BuildPlayer: " + report.summary.result + " errors=" + report.summary.totalErrors);
        Debug.Log("[Builder] BUILD OK: " + report.summary.outputPath + " bytes=" + report.summary.totalSize);
      } catch (Exception e) {
        Debug.LogError("[Builder] BUILD FAIL: " + e);
      }
    }
  }
}

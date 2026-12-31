using System.Collections.Generic;
using UnityEngine;

namespace Tropa {
  /**
   * Строители сюжетных сцен «Тропа свинопаса 3D» — порт src/game/levels.ts
   * (buildVillage, buildRide, buildStreetScene, buildCity, buildMarket, buildEscape)
   * и нужных фабрик src/world/factories.ts (makeIzba, makeTree, makeFenceRun,
   * makeCart, makeHorse, makePig, makeLamp, makeStall + декор NPC).
   * Вся геометрия — кубы через WorldGen.Box (колёса — цилиндры, как у машин в WorldGen.cs).
   * Координаты перенесены из three.js как есть (обе системы левосторонние, z не инвертируем).
   */
  public static class StoryScenes {
    /** Телега текущей сцены — её двигают механики (поездка, погоня, побег). */
    public static GameObject Cart;

    /** Свиньи из телеги текущей сцены (3 шт., как в makeCart) — для механик. */
    public static readonly List<GameObject> ScenePigs = new List<GameObject>();

    /** Камни-поговорки не строим: парящие кубы-поговорки со сбором делает Campaign.SpawnSaying. */

    /** Ямы на дороге сцены Ride: (x, z) — механика тряски телеги. */
    public static readonly List<Vector2> RideHoles = new List<Vector2>();

    /** Сторожа-патрульные сцен Chase/Escape — для механики погони. */
    public static readonly List<GameObject> EscapeGuards = new List<GameObject>();

    /** Корень текущей сцены (сюда же StoryCats вешает котиков). */
    public static Transform WorldRoot;

    static Transform world;
    static Seed rnd;

    // --- материалы текущей сцены (пересоздаются на каждый билд, как в WorldGen.Mat) ---
    static Material grassM;
    static Material roadM;
    static Material holeM;
    static Material cobbleM;
    static Material woodM;
    static Material plankM;
    static Material darkM;
    static Material ironM;
    static Material sackM;
    static Material strawM;
    static Material trunkM;
    static Material leafM;
    static Material leafM2;
    static Material stoneM;
    static Material waterM;
    static Material winM;
    static Material lampM;
    static Material poleM;
    static Material roofM;
    static Material endWallM;
    static Material gateM;
    static Material canopyM;
    static Material chevM;
    static Material sailM;
    static Material signM;
    static Material frameM;
    static readonly Material[] wallMats = new Material[4];

    // ============================================================
    // ШЕСТЬ ФИКСИРОВАННЫХ СТРОИТЕЛЕЙ
    // ============================================================

    /** ДЕРЕВНЯ: прощание с матерью (порт buildVillage). */
    public static void VillageBuild() {
      InitDayMats();
      ClearScene(101u);
      Lighting(0xcfe8f0, 0.042f, 0xbfdfff, 0x5a7a44, 0.9f, 0xfff2d0, 1.05f, new Vector3(18f, 26f, 10f));

      GroundPlane(300f, 300f, grassM, 0f, 0f, 0f);
      GroundPlane(6f, 40f, roadM, 0f, 0.01f, -14f);

      Izba(-8f, 0f, 0.3f, 1f);
      Izba(9f, -4f, -0.4f, 0.85f);
      Tree(-13f, -6f, 1.3f);
      Tree(14f, 4f, 1.1f);
      Tree(-4f, -16f, 1.2f);
      FenceRun(-20f, -22f, 20f, -22f, woodM);
      FenceRun(-20f, 16f, 20f, 16f, woodM);
      FenceRun(-20f, -22f, -20f, 16f, woodM);
      FenceRun(20f, -22f, 20f, 16f, woodM);

      // мать (dress + scarf, как в оригинале)
      var mother = Npc(0x7a5a8a, 0x7a5a8a, false, 0, 3.2f, 1.5f, -2.2f);
      AddSkirt(mother, M(0x7a5a8a));
      AddScarf(mother);

      Cart = PlaceCart(0f, 6f, 0f, false);

      // живое окружение деревни
      Chicken(-7f, 5f, false, 1f);
      Chicken(-6f, 6.5f, false, 1f);
      Chicken(7.5f, 3f, false, 0.9f);
      Well(-4f, -9f);
      Haystack(13f, -10f, 1f);
      Haystack(15f, -7.5f, 0.7f);
      Bush(-11f, 6f, 1f);
      Bush(11.5f, -6f, 1f);
      Bush(-2f, -14f, 1f);
      Bush(16f, 2f, 1f);
      Bush(-16f, -2f, 1f);
      FlowerPatch(-3f, -5f);
      FlowerPatch(4f, -8f);
      FlowerPatch(8f, 0f);
      FlowerPatch(-12f, -8f);
      FlowerPatch(2f, 3f);
      FlowerPatch(-8f, 8f);

      PlayerStart(0f, 7.5f, -0.6f);
      StoryCats.Spawn("village");
    }

    /** ДОРОГА: поездка с ямами (порт buildRide). */
    public static void RideBuild() {
      InitDayMats();
      ClearScene(202u);
      Lighting(0xd8ecd8, 0.04f, 0xcfe8ff, 0x6a9c49, 0.95f, 0xfff2d0, 1.0f, new Vector3(14f, 30f, 6f));

      GroundPlane(400f, 500f, grassM, 0f, 0f, -150f);
      GroundPlane(9f, 320f, roadM, 0f, 0.01f, -140f);

      FenceRun(-5f, 14f, -5f, -300f, woodM);
      FenceRun(5f, 14f, 5f, -300f, woodM);
      float z = 10f;
      while (z > -300f) {
        Tree(rnd.Range(-24f, -8f), z, rnd.Range(0.9f, 1.5f));
        Tree(rnd.Range(8f, 24f), z - 5f, rnd.Range(0.9f, 1.5f));
        z -= rnd.Range(9f, 18f);
      }

      // ямы: тёмные заплатки на дороге, координаты наружу для механики тряски
      float hz = -14f;
      while (hz > -290f) {
        float hx = rnd.Range(-2.8f, 2.8f);
        float size = rnd.Range(1.1f, 1.9f);
        WorldGen.Box(world, size, 0.02f, size, holeM, hx, 0.02f, hz, 0f, false);
        RideHoles.Add(new Vector2(hx, hz));
        hz -= rnd.Range(7f, 13f);
      }

      Cart = PlaceCart(0f, 6f, 0f, false);

      // живая дорога: мельницы, стога, пугала, птицы, кусты
      Windmill(-14f, -60f, 1.6f);
      Windmill(15f, -180f, 1.4f);
      Haystack(-11f, -30f, 0.9f);
      Haystack(-13f, -95f, 1.1f);
      Haystack(12f, -140f, 1f);
      Haystack(-12f, -230f, 0.8f);
      Scarecrow(10f, -45f);
      Scarecrow(-11f, -160f);
      Scarecrow(11f, -250f);
      Chicken(9f, -70f, false, 1f);
      Chicken(11f, -71.5f, false, 1f);
      Chicken(-10f, -205f, false, 0.9f);
      Bush(-9f, -20f, 1.2f);
      Bush(10f, -55f, 1.2f);
      Bush(-10f, -120f, 1.2f);
      Bush(9f, -175f, 1.2f);
      Bush(-9f, -225f, 1.2f);
      FlowerPatch(3f, -18f);
      FlowerPatch(-4f, -48f);
      FlowerPatch(3f, -90f);
      FlowerPatch(-3f, -140f);
      FlowerPatch(4f, -210f);
      FlowerPatch(-4f, -260f);

      PlayerStart(0f, 6f, 0f);
      StoryCats.Spawn("ride");
    }

    /** НОЧНОЙ ГОРОД: встреча с бандой атамана (порт buildCity + buildStreetScene('city')). */
    public static void CityBuild() {
      BuildStreet(true);

      // банда у перекрёстка: атаман с цепью и двое подручных
      var ataman = Npc(0x3a3a3a, 0x2b2b2b, false, 0, 0f, -26f, Mathf.PI);
      AddChain(ataman);
      var kanalya = Npc(0x4a4a52, 0x2b2b2b, false, 1, -1.7f, -25.2f, Mathf.PI + 0.4f);
      var fitil = Npc(0x35404a, 0x2b2b2b, false, 0, 1.7f, -25.4f, Mathf.PI - 0.4f);
      AddBeanie(fitil);

      Cart = PlaceCart(2.6f, 2f, 0.35f, true);
      PlayerStart(0f, 6f, 0f);
      StoryCats.Spawn("city");
    }

    /** РЫНОК: ночная площадь, торговые ряды, шатёр купца, задворки (порт buildMarket). */
    public static void MarketBuild() {
      InitNightMats(true);
      ClearScene(404u);
      Lighting(0x503a50, 0.05f, 0xc098b0, 0x4a3644, 0.8f, 0xd8a8a0, 0.5f, new Vector3(-14f, 24f, -10f));

      // площадь — длинная, до задворок на севере
      GroundPlane(48f, 92f, cobbleM, 0f, 0f, -37f);

      // периметр площади: дома вдоль стен, проход — вход с юга
      for (float x = -21f; x <= 21f; x += 7.2f) {
        if (Mathf.Abs(x) < 5f) continue;
        PlazaHouse(x, 9f, 8f, wallMats[0]);
        PlazaHouse(x, -73f, 10f, wallMats[1]);
      }
      // корпуса вдоль боковых стен
      for (int s = 0; s < 2; s++) {
        float sx = s == 0 ? -1f : 1f;
        int wi = 0;
        foreach (float bz in new[] { -8f, -20f, -32f, -44f, -56f, -68f }) {
          float h = rnd.Range(8f, 12f);
          WorldGen.Box(world, 7f, h, 9f, wallMats[wi++ % 4], sx * 23.5f, h / 2f, bz);
          WorldGen.Box(world, 0.08f, 0.9f, 0.7f, winM, sx * 19.96f, h * 0.45f, bz);
          Obstacles.Add(sx * 23.5f - 3.5f, sx * 23.5f + 3.5f, bz - 4.5f, bz + 4.5f);
        }
      }
      // задняя стена с воротами (в оригинале без препятствия — проход в воротах)
      WorldGen.Box(world, 30f, 9f, 2f, endWallM, 0f, 4.5f, -78f);
      WorldGen.Box(world, 4.4f, 6.4f, 2.3f, gateM, 0f, 3.2f, -78f);
      // входная арка
      WorldGen.Box(world, 1.6f, 7.5f, 1.6f, M(0x4a3a44), -5.2f, 3.75f, 7f);
      WorldGen.Box(world, 1.6f, 7.5f, 1.6f, M(0x4a3a44), 5.2f, 3.75f, 7f);
      WorldGen.Box(world, 12f, 1.4f, 1.8f, M(0x4a3a44), 0f, 7.6f, 7f);

      // торговые ряды: два ряда лавок лицом к центру
      foreach (float rz in new[] { -10f, -17f, -24f, -31f }) {
        for (int s = 0; s < 2; s++) {
          float sv = s == 0 ? -1f : 1f;
          Stall(sv * 5.8f, rz, sv > 0f ? -90f : 90f);
          Obstacles.Add(sv * 5.8f - 1.5f, sv * 5.8f + 1.5f, rz - 1.2f, rz + 1.2f);
        }
      }
      // колодец в центре площади
      Well(0f, -18f);
      Obstacles.Add(-1.1f, 1.1f, -19.1f, -16.9f);
      // бочки и ящики у рядов
      Barrel(-4.4f, -13.6f);
      Barrel(4.5f, -27.4f);
      Crate(4.4f, -13.5f, 0.9f);
      Crate(-4.5f, -27.5f, 1f);

      // шатёр купца в глубине площади
      foreach (float px in new[] { -2.6f, 2.6f }) {
        WorldGen.Box(world, 0.22f, 3.6f, 0.22f, M(0x6a4a28), px, 1.8f, -40f);
        Obstacles.Add(px - 0.3f, px + 0.3f, -40.3f, -39.7f);
      }
      var canopy = WorldGen.Box(world, 6.2f, 0.12f, 4.4f, canopyM, 0f, 3.7f, -40f, 0f, false);
      canopy.transform.localRotation = Quaternion.Euler(6.9f, 0f, 0f);
      PointLightAt(0f, 3.4f, -40f, 9f, 1.1f);
      TextSign("КУПЕЦ", 3.6f, 1f, 0f, 4.9f, -39.4f, 0f);

      // светящаяся дорожка стрелок к купцу
      foreach (float cz in new[] { -12f, -20f, -28f, -36f })
        WorldGen.Box(world, 0.9f, 0.03f, 0.9f, chevM, 0f, 0.03f, cz, 45f, false);
      // фонарики вдоль прохода к купцу
      foreach (var p in new[] { new Vector2(2.2f, -12f), new Vector2(-2.2f, -20f), new Vector2(2.2f, -28f), new Vector2(-2.2f, -36f) }) {
        Lamp(p.x, p.y, false);
        Obstacles.Add(p.x - 0.25f, p.x + 0.25f, p.y - 0.25f, p.y + 0.25f);
      }

      // купец: толстый, в шляпе и золотой цепи, с мешком
      var merchant = Npc(0x6a3a8a, 0x3a2a4a, true, 0, 0f, -41f, Mathf.PI);
      AddRichHat(merchant);
      AddGoldChain(merchant);
      AddSack(merchant);

      // фонари по углам площади
      foreach (var p in new[] { new Vector2(-11f, -4f), new Vector2(11f, -4f), new Vector2(-11f, -36f), new Vector2(11f, -36f) })
        Lamp(p.x, p.y, true);

      // толпа зевак в центральном проходе
      for (int i = 0; i < 8; i++)
        Pedestrian(rnd.Range(-3.5f, 3.5f), rnd.Range(-34f, -8f));
      // голуби у колодца
      Chicken(1.8f, -16.5f, true, 0.7f);
      Chicken(-1.6f, -16.8f, true, 0.7f);
      Chicken(0.9f, -15.8f, true, 0.65f);
      Chicken(2.4f, -20.5f, true, 0.7f);
      Chicken(-2.2f, -21.5f, true, 0.7f);

      // ЗАДВОРКИ (север площади): свинарники, телеги, стога, фонари
      PigPen(-8f, -54f, 2);
      PigPen(8f, -54f, 2);
      PigPen(-8f, -63f, 1);
      FenceRun(-13f, -70f, 13f, -70f, woodM);
      Obstacles.Add(-13f, 13f, -70.3f, -69.7f);
      Haystack(-11f, -66f, 1f);
      Haystack(11.5f, -66f, 0.85f);
      Barrel(-4.6f, -58f);
      Crate(4.6f, -58.5f, 1f);
      Barrel(6.2f, -44f);
      Crate(-6.2f, -44.5f, 0.9f);
      foreach (var p in new[] { new Vector2(-4f, -50f), new Vector2(4f, -50f), new Vector2(-4f, -64f), new Vector2(4f, -64f) }) {
        Lamp(p.x, p.y, false);
        Obstacles.Add(p.x - 0.25f, p.x + 0.25f, p.y - 0.25f, p.y + 0.25f);
      }
      // телега у задворок (декор: свиньи не попадают в ScenePigs)
      PlaceCart(-2f, -60f, 0.5f, true, false);
      Obstacles.Add(-3.2f, -0.8f, -61.2f, -58.8f);
      Pedestrian(0f, -52f);
      Pedestrian(2f, -60f);

      Cart = PlaceCart(3f, 3f, 0.35f, true);
      PlayerStart(0f, 4f, 0f);
      StoryCats.Spawn("market");
    }

    /** ПОГОНЯ: ночная улица, сторожа насторожены (декорации; погоню ведут механики). */
    public static void ChaseBuild() {
      BuildStreet(false);
      SpawnPatrol(true);
      Obstacles.Add(-3.6f, -1.2f, -3.4f, -0.6f);
      Cart = PlaceCart(-2.4f, -2f, 0.2f, true);
      PlayerStart(0f, -14f, 0f);
      StoryCats.Spawn("chase");
    }

    /** ПОБЕГ: ночная улица со сторожами-патрульными (порт buildEscape). */
    public static void EscapeBuild() {
      BuildStreet(false);
      SpawnPatrol(false);
      Obstacles.Add(-3.6f, -1.2f, -3.4f, -0.6f);
      Cart = PlaceCart(-2.4f, -2f, 0.2f, true);
      PlayerStart(0f, -14f, 0f);
      StoryCats.Spawn("escape");
    }

    // ============================================================
    // ОБЩАЯ НОЧНАЯ УЛИЦА (город / погоня / побег)
    // ============================================================

    /** Порт buildStreetScene(kind): мостовая, дома-коробки, стена с воротами, фонари. */
    static void BuildStreet(bool cityKind) {
      InitNightMats(false);
      ClearScene(303u);
      Lighting(0x4a4270, 0.055f, 0x9a90c8, 0x3a3244, 0.72f, 0xafa0d8, 0.5f, new Vector3(-12f, 22f, -8f));

      GroundPlane(30f, 200f, cobbleM, 0f, 0f, -80f);

      // ряды домов-коробок вдоль улицы, между ними широкие ниши — можно прятаться
      float z = 6f;
      int vi = 0;
      while (z > -110f) {
        float d = rnd.Range(8f, 12f);
        float h = rnd.Range(7f, 14f);
        float w = rnd.Range(7f, 9f);
        for (int k = 0; k < 2; k++) {
          float s = k == 0 ? 1f : -1f;
          var wallM = wallMats[(vi + (s > 0f ? 0 : 2)) % 4];
          float cx = s * (8.5f + w / 2f);
          float cz = z - d / 2f;
          WorldGen.Box(world, w, h, d, wallM, cx, h / 2f, cz);
          WorldGen.Box(world, w + 0.6f, 0.5f, d + 0.6f, roofM, cx, h + 0.2f, cz);
          // светящиеся окна на фасаде (в оригинале — emissive-текстура стен)
          WorldGen.Box(world, 0.08f, 0.8f, 0.6f, winM, s * 8.47f, h * 0.4f, cz - d * 0.2f);
          WorldGen.Box(world, 0.08f, 0.8f, 0.6f, winM, s * 8.47f, h * 0.72f, cz + d * 0.2f);
          Obstacles.Add(cx - w / 2f, cx + w / 2f, cz - d / 2f, cz + d / 2f);
        }
        z -= d + rnd.Range(2.5f, 4.5f);
        vi++;
      }

      // стена с воротами в конце улицы (в оригинале без препятствия)
      WorldGen.Box(world, 30f, 9f, 2f, endWallM, 0f, 4.5f, -118f);
      WorldGen.Box(world, 4.4f, 6.4f, 2.3f, gateM, 0f, 3.2f, -118f);

      if (cityKind) {
        // вывеска корчмы на стене ближайшего дома + кронштейны
        TextSign("КОРЧМА", 3f, 1.1f, 8.46f, 4.2f, -34f, -90f);
        WorldGen.Box(world, 1.2f, 0.08f, 0.08f, roofM, 7.86f, 4.6f, -33.6f);
        WorldGen.Box(world, 1.2f, 0.08f, 0.08f, roofM, 7.86f, 3.8f, -34.4f);
      }

      // фонари вдоль улицы (реальный свет — через один)
      int li = 0;
      foreach (float lz in new[] { 0f, -18f, -36f, -54f, -72f, -90f }) {
        foreach (float lx in new[] { -7.2f, 7.2f }) {
          Lamp(lx, lz, li % 2 == 0);
          li++;
        }
      }
    }

    /** Патруль сторожей (порт makeGuard, x5). */
    static void SpawnPatrol(bool alerted) {
      // маршруты для механик: (x, z) z0..z1, скорость:
      // (-1.6,-25) -32..-18 1.6 | (1.6,-38) -46..-30 1.8 | (-1.2,-56) -64..-48 2.0
      // (1.2,-75) -84..-66 2.2 | (0,-95) -102..-88 2.4
      float[] xs = { -1.6f, 1.6f, -1.2f, 1.2f, 0f };
      float[] zs = { -25f, -38f, -56f, -75f, -95f };
      float[] dirs = alerted ? new[] { 1f, 1f, 1f, 1f, 1f } : new[] { -1f, 1f, -1f, 1f, -1f };
      for (int i = 0; i < 5; i++)
        EscapeGuards.Add(MakeGuard(xs[i], zs[i], dirs[i]));
    }

    /** Сторожа с фонарём-кубом (порт makeGuard). */
    static GameObject MakeGuard(float x, float z, float dir) {
      var m = Npc(0x5a3038, 0x2e2020, false, 1, x, z, dir > 0f ? Mathf.PI : 0f);
      WorldGen.Box(m.transform, 0.17f, 0.2f, 0.17f, lampM, 0.42f, 1.05f, 0.22f, 0f, false);
      return m;
    }

    // ============================================================
    // СЛУЖЕБНЫЕ ХЕЛПЕРЫ СЦЕН
    // ============================================================

    /** Аналог clearWorld(): снос прошлой сцены и базового мира, чистый список препятствий. */
    static void ClearScene(uint seed) {
      if (WorldRoot != null) UnityUtil.Destroy(WorldRoot.gameObject);
      var old = GameObject.Find("~World");
      if (old != null) UnityUtil.Destroy(old);
      WorldRoot = new GameObject("~StoryWorld").transform;
      world = WorldRoot;
      Cart = null;
      ScenePigs.Clear();
      RideHoles.Clear();
      EscapeGuards.Clear();
      Obstacles.Reset();
      rnd = new Seed(seed);
    }

    /** Свет и туман сцены: порт scene.fog (FogExp2) + hemisphere + направленный свет. */
    static void Lighting(uint fog, float density, uint hemiSky, uint hemiGround, float hemiInt,
        uint sunCol, float sunInt, Vector3 sunFrom) {
      RenderSettings.fog = true;
      RenderSettings.fogMode = FogMode.ExponentialSquared;
      RenderSettings.fogColor = HexColor(fog);
      RenderSettings.fogDensity = density;
      RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
      RenderSettings.ambientLight = Color.Lerp(HexColor(hemiGround), HexColor(hemiSky), 0.7f) * (hemiInt * 0.75f);
      Light sun = FindDirectionalLight();
      sun.color = HexColor(sunCol);
      sun.intensity = sunInt;
      sun.transform.rotation = Quaternion.LookRotation((-sunFrom).normalized);
      if (Camera.main != null) Camera.main.backgroundColor = HexColor(fog);
    }

    static Light FindDirectionalLight() {
      Light[] ls = Object.FindObjectsOfType<Light>();
      foreach (var l in ls)
        if (l.type == LightType.Directional) return l;
      var go = new GameObject("~StorySun");
      var nl = go.AddComponent<Light>();
      nl.type = LightType.Directional;
      return nl;
    }

    /** Плоская земля/дорога: Plane 10x10 масштабируется, как в WorldGen.Build. */
    static void GroundPlane(float sx, float sz, Material m, float x, float y, float z) {
      var p = GameObject.CreatePrimitive(PrimitiveType.Plane);
      p.transform.SetParent(world, false);
      p.transform.localScale = new Vector3(sx / 10f, 1f, sz / 10f);
      p.transform.localPosition = new Vector3(x, y, z);
      p.GetComponent<Renderer>().sharedMaterial = m;
      p.isStatic = true;
    }

    /** Старт игрока: позиция и рыскание (в радианах, как player.yaw в three.js). */
    static void PlayerStart(float x, float z, float yawRad) {
      Player.SetPos(x, z, yawRad);
    }

    static Material M(uint hex) {
      return WorldGen.Mat(HexColor(hex));
    }

    static Color32 HexColor(uint hex) {
      return new Color32((byte)((hex >> 16) & 0xff), (byte)((hex >> 8) & 0xff), (byte)(hex & 0xff), 0xff);
    }

    static Color32 Skin() {
      return new Color32(0xe0, 0xb4, 0x8a, 0xff);
    }

    static void InitSharedMats() {
      woodM = M(0x8a6a44);
      plankM = M(0xd8b078);
      darkM = M(0x5a3a1a);
      ironM = M(0x3a3a40);
      sackM = M(0xb59a6a);
      strawM = M(0xc8a850);
      trunkM = M(0x6e431e);
      leafM = M(0x4c8c44);
      leafM2 = M(0x3f7a3a);
      stoneM = M(0x8a8a92);
      waterM = M(0x2a4a6a);
      winM = M(0xffd97a);
      lampM = M(0xffd070);
      poleM = M(0x2e2a24);
      sailM = M(0xe8dcc0);
      signM = M(0x5a2430);
      frameM = M(0xe8c84a);
      wallMats[0] = M(0x4a4258);
      wallMats[1] = M(0x54495a);
      wallMats[2] = M(0x3f3a4e);
      wallMats[3] = M(0x4e4658);
    }

    static void InitDayMats() {
      InitSharedMats();
      grassM = M(0x7d9a52);
      roadM = M(0x8a6f4d);
      holeM = M(0x3a2c1a);
    }

    static void InitNightMats(bool market) {
      InitSharedMats();
      cobbleM = M(market ? 0x5e5560u : 0x565264u);
      roofM = M(0x2e2838);
      endWallM = M(0x3a3040);
      gateM = M(0x241d2c);
      canopyM = M(0xb06058);
      chevM = M(0xffd86a);
    }

    // ============================================================
    // ФАБРИКИ РЕКВИЗИТА (порт factories.ts и ambient.ts)
    // ============================================================

    /** NPC через NpcFactory с расстановкой (позиция/рыскание как в levels.ts). */
    static GameObject Npc(uint jacket, uint pants, bool fat, int hat, float x, float z, float yawRad) {
      var npc = NpcFactory.Make(HexColor(jacket), HexColor(pants), Skin(), fat, hat);
      npc.transform.SetParent(world, false);
      npc.transform.localPosition = new Vector3(x, 0f, z);
      npc.transform.localRotation = Quaternion.Euler(0f, yawRad * Mathf.Rad2Deg, 0f);
      return npc;
    }

    /** Юбка (dress) поверх ног NPC. */
    static void AddSkirt(GameObject npc, Material m) {
      var skirt = GameObject.CreatePrimitive(PrimitiveType.Cube);
      skirt.transform.SetParent(npc.transform, false);
      skirt.transform.localScale = new Vector3(0.55f, 0.78f, 0.55f);
      skirt.transform.localPosition = new Vector3(0f, 0.38f, 0f);
      skirt.GetComponent<Renderer>().sharedMaterial = m;
      UnityUtil.Destroy(skirt.GetComponent<Collider>());
    }

    /** Платок/шарф на шее. */
    static void AddScarf(GameObject npc) {
      WorldGen.Box(npc.transform, 0.3f, 0.14f, 0.3f, M(0xb03a5b), 0f, 1.16f, 0f, 0f, false);
    }

    /** Цепь на бедре (атаман). */
    static void AddChain(GameObject npc) {
      WorldGen.Box(npc.transform, 0.2f, 0.05f, 0.05f, M(0xcccccc), 0.4f, 0.55f, 0.1f, 0f, false);
    }

    /** Золотая цепь на груди (купец). */
    static void AddGoldChain(GameObject npc) {
      WorldGen.Box(npc.transform, 0.34f, 0.06f, 0.06f, M(0xffd24a), 0f, 1.05f, 0.16f, 0f, false);
    }

    /** Богатая шляпа с полями (купец). */
    static void AddRichHat(GameObject npc) {
      WorldGen.Box(npc.transform, 0.56f, 0.05f, 0.56f, M(0x2e2438), 0f, 1.55f, 0f, 0f, false);
      WorldGen.Box(npc.transform, 0.32f, 0.32f, 0.32f, M(0x2e2438), 0f, 1.74f, 0f, 0f, false);
    }

    /** Шапка-бини (Фитиль). */
    static void AddBeanie(GameObject npc) {
      WorldGen.Box(npc.transform, 0.36f, 0.16f, 0.36f, M(0x3a3a3a), 0f, 1.47f, 0f, 0f, false);
    }

    /** Мешок за плечом (купец, порт makeSackMesh). */
    static void AddSack(GameObject npc) {
      WorldGen.Box(npc.transform, 0.4f, 0.5f, 0.4f, sackM, 0.55f, 0.35f, 0.35f, 0f, false);
    }

    /** Прохожий (порт addPedestrian, статичный). */
    static void Pedestrian(float x, float z) {
      uint[] jackets = { 0x5a4a6a, 0x4a5a3a, 0x6a4a3a, 0x3a4a5a, 0x7a5a4a };
      uint[] dressCols = { 0x7a5a8a, 0x8a6a4a, 0x4a6a5a };
      bool dress = rnd.Chance(0.4f);
      var npc = Npc(jackets[rnd.Int(0, jackets.Length)], 0x2b2b2b, false, rnd.Chance(0.3f) ? 1 : 0, x, z, rnd.Range(0f, 360f) * Mathf.Deg2Rad);
      if (dress) AddSkirt(npc, M(dressCols[rnd.Int(0, dressCols.Length)]));
    }

    /** Изба с окном (порт makeIzba; крыша — куб вместо пирамиды). */
    static void Izba(float x, float z, float yawRad, float s) {
      var g = new GameObject("~izba");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, yawRad * Mathf.Rad2Deg, 0f);
      WorldGen.Box(g.transform, 5f * s, 3f * s, 4f * s, woodM, 0f, 1.5f * s, 0f);
      WorldGen.Box(g.transform, 5.8f * s, 1.7f * s, 5.8f * s, strawM, 0f, 4f * s, 0f, 45f);
      WorldGen.Box(g.transform, 1.1f, 1.1f, 0.14f, winM, 0f, 1.6f * s, 2.02f * s, 0f, false);
    }

    /** Дерево: ствол + три куба кроны (порт makeTree, процедурный фолбэк). */
    static void Tree(float x, float z, float s) {
      var g = new GameObject("~tree");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      WorldGen.Box(g.transform, 0.4f * s, 1.7f * s, 0.4f * s, trunkM, 0f, 0.85f * s, 0f);
      for (int i = 0; i < 3; i++) {
        float r = (i == 0 ? 1.5f : 1.25f) * s;
        WorldGen.Box(g.transform, r, r * 0.85f, r, i == 0 ? leafM : leafM2,
          rnd.Range(-0.25f, 0.25f) * s, (1.9f + i * 0.6f) * s, rnd.Range(-0.25f, 0.25f) * s, rnd.Range(0f, 90f));
      }
    }

    /** Забор-секция между точками: столбики + две перекладины (порт makeFenceRun). */
    static void FenceRun(float x1, float z1, float x2, float z2, Material m) {
      var g = new GameObject("~fence");
      g.transform.SetParent(world, false);
      float dx = x2 - x1;
      float dz = z2 - z1;
      float len = Mathf.Sqrt(dx * dx + dz * dz);
      int n = Mathf.Max(2, Mathf.RoundToInt(len / 2f));
      for (int i = 0; i <= n; i++)
        WorldGen.Box(g.transform, 0.12f, 1.1f, 0.12f, m, x1 + dx * i / n, 0.55f, z1 + dz * i / n);
      float yaw = -Mathf.Atan2(dz, dx) * Mathf.Rad2Deg;
      WorldGen.Box(g.transform, len, 0.09f, 0.06f, m, x1 + dx / 2f, 0.45f, z1 + dz / 2f, yaw);
      WorldGen.Box(g.transform, len, 0.09f, 0.06f, m, x1 + dx / 2f, 0.85f, z1 + dz / 2f, yaw);
    }

    /** Курица/голубь из кубов (порт addChicken, статичная). */
    static void Chicken(float x, float z, bool gray, float scale) {
      var g = new GameObject("~chicken");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, rnd.Range(0f, 360f), 0f);
      g.transform.localScale = Vector3.one * scale;
      uint[] cols = { 0xd8c8a8, 0xc05838, 0xe8dcc8 };
      var colM = gray ? M(0x8a9098) : M(cols[rnd.Int(0, cols.Length)]);
      WorldGen.Box(g.transform, 0.37f, 0.3f, 0.29f, colM, 0f, 0.2f, 0f, 0f, false);
      WorldGen.Box(g.transform, 0.17f, 0.17f, 0.17f, colM, 0.14f, 0.36f, 0f, 0f, false);
      if (!gray) WorldGen.Box(g.transform, 0.06f, 0.12f, 0.1f, M(0xd03030), 0.13f, 0.46f, 0f, 0f, false);
      WorldGen.Box(g.transform, 0.08f, 0.05f, 0.05f, M(0xe8a03c), 0.23f, 0.35f, 0f, 0f, false);
      var tail = WorldGen.Box(g.transform, 0.12f, 0.16f, 0.24f, colM, -0.19f, 0.28f, 0f, 0f, false);
      tail.transform.localRotation = Quaternion.Euler(0f, 0f, 75f);
    }

    /** Колодец (порт addWell). */
    static void Well(float x, float z) {
      var g = new GameObject("~well");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      WorldGen.Box(g.transform, 1.7f, 0.8f, 1.7f, stoneM, 0f, 0.4f, 0f);
      WorldGen.Box(g.transform, 1.2f, 0.04f, 1.2f, waterM, 0f, 0.82f, 0f);
      foreach (float px in new[] { -0.8f, 0.8f })
        WorldGen.Box(g.transform, 0.12f, 1.9f, 0.12f, M(0x6e4a28), px, 1.3f, 0f);
      WorldGen.Box(g.transform, 2.1f, 0.1f, 1.1f, M(0x8a5a30), 0f, 2.3f, 0f);
      WorldGen.Box(g.transform, 1.7f, 0.5f, 1.7f, M(0x5a3a1a), 0f, 2.65f, 0f, 45f);
      var bar = WorldGen.Box(g.transform, 1.6f, 0.08f, 0.08f, M(0x4a3018), 0f, 1.85f, 0f);
      bar.transform.localRotation = Quaternion.Euler(0f, 0f, 90f);
    }

    /** Стог сена (порт addHaystack). */
    static void Haystack(float x, float z, float s) {
      var g = new GameObject("~haystack");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      WorldGen.Box(g.transform, 1.7f * s, 1.4f * s, 1.7f * s, M(0xd8b858), 0f, 0.7f * s, 0f, rnd.Range(0f, 90f));
    }

    /** Пугало (порт addScarecrow). */
    static void Scarecrow(float x, float z) {
      var g = new GameObject("~scarecrow");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      WorldGen.Box(g.transform, 0.12f, 1.8f, 0.12f, M(0x6e4a28), 0f, 0.9f, 0f);
      WorldGen.Box(g.transform, 1.1f, 0.1f, 0.1f, M(0x6e4a28), 0f, 1.45f, 0f);
      WorldGen.Box(g.transform, 0.32f, 0.32f, 0.32f, M(0xd8b858), 0f, 1.75f, 0f, 0f, false);
      WorldGen.Box(g.transform, 0.5f, 0.3f, 0.5f, M(0x8a6a30), 0f, 2f, 0f, 45f, false);
      WorldGen.Box(g.transform, 0.5f, 0.5f, 0.2f, M(0x9a4a4a), 0f, 1.2f, 0f);
    }

    /** Бочка (порт addBarrel). */
    static void Barrel(float x, float z) {
      var g = new GameObject("~barrel");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, rnd.Range(0f, 180f), 0f);
      WorldGen.Box(g.transform, 0.58f, 0.75f, 0.58f, M(0x6e4a28), 0f, 0.38f, 0f);
      foreach (float by in new[] { 0.15f, 0.6f })
        WorldGen.Box(g.transform, 0.62f, 0.05f, 0.62f, M(0x3a3a3a), 0f, by, 0f);
    }

    /** Ящик (порт addCrate). */
    static void Crate(float x, float z, float s) {
      WorldGen.Box(world, 0.6f * s, 0.6f * s, 0.6f * s, M(0xa8845a), x, 0.3f * s, z, rnd.Range(-23f, 23f));
    }

    /** Куст (порт addBush). */
    static void Bush(float x, float z, float s) {
      var g = new GameObject("~bush");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      uint[] cols = { 0x3f7a3a, 0x4c8c44, 0x5a9a48 };
      for (int i = 0; i < 3; i++) {
        float r = rnd.Range(0.45f, 0.7f) * s;
        WorldGen.Box(g.transform, r, r * 0.85f, r, M(cols[rnd.Int(0, cols.Length)]),
          rnd.Range(-0.2f, 0.2f) * s, rnd.Range(0.2f, 0.35f) * s, rnd.Range(-0.2f, 0.2f) * s, rnd.Range(0f, 90f));
      }
    }

    /** Клумба (порт addFlowerPatch). */
    static void FlowerPatch(float x, float z) {
      var g = new GameObject("~flowers");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      uint[] cols = { 0xe8709a, 0xe8c84a, 0xffffff, 0x9a7ae8 };
      int n = 4 + rnd.Int(0, 4);
      for (int i = 0; i < n; i++) {
        float fx = rnd.Range(-0.6f, 0.6f);
        float fz = rnd.Range(-0.6f, 0.6f);
        WorldGen.Box(g.transform, 0.04f, 0.22f, 0.04f, M(0x4a8a3a), fx, 0.11f, fz, 0f, false);
        WorldGen.Box(g.transform, 0.09f, 0.09f, 0.09f, M(cols[rnd.Int(0, cols.Length)]), fx, 0.26f, fz, 0f, false);
      }
    }

    /** Мельница, крыльями к дороге (порт addWindmill, крылья статичные). */
    static void Windmill(float x, float z, float s) {
      var g = new GameObject("~windmill");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, (Mathf.Atan2(-x, -z) + Mathf.PI) * Mathf.Rad2Deg, 0f);
      WorldGen.Box(g.transform, 2f * s, 4f * s, 2f * s, M(0xcbb694), 0f, 2f * s, 0f);
      WorldGen.Box(g.transform, 2.7f * s, 1f * s, 2.7f * s, M(0x6e4a28), 0f, 4.6f * s, 0f, 45f);
      WorldGen.Box(g.transform, 0.35f * s, 5.2f * s, 0.1f, sailM, 0f, 4.2f * s, 1.15f * s, 0f, false);
      var b2 = WorldGen.Box(g.transform, 0.35f * s, 5.2f * s, 0.1f, sailM, 0f, 4.2f * s, 1.15f * s, 0f, false);
      b2.transform.localRotation = Quaternion.Euler(0f, 0f, 90f);
      WorldGen.Box(g.transform, 0.5f * s, 0.5f * s, 0.3f * s, M(0x6e4a28), 0f, 4.2f * s, 1.15f * s);
    }

    /** Фонарь: столб + светящийся куб, опционально реальный PointLight (порт makeLamp). */
    static void Lamp(float x, float z, bool realLight) {
      var g = new GameObject("~lamp");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      WorldGen.Box(g.transform, 0.14f, 3.4f, 0.14f, poleM, 0f, 1.7f, 0f);
      WorldGen.Box(g.transform, 0.3f, 0.3f, 0.3f, lampM, 0f, 3.45f, 0f, 0f, false);
      if (realLight) PointLightAt(x, 3.4f, z, 10f, 1.1f);
    }

    static void PointLightAt(float x, float y, float z, float range, float intensity) {
      var lgo = new GameObject("~light");
      lgo.transform.SetParent(world, false);
      lgo.transform.localPosition = new Vector3(x, y, z);
      var l = lgo.AddComponent<Light>();
      l.type = LightType.Point;
      l.color = HexColor(0xffc060);
      l.range = range;
      l.intensity = intensity;
    }

    /** Лавка торгового ряда (порт makeStall). */
    static void Stall(float x, float z, float yawDeg) {
      var g = new GameObject("~stall");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, yawDeg, 0f);
      WorldGen.Box(g.transform, 2.4f, 0.12f, 1.3f, woodM, 0f, 0.85f, 0f);
      foreach (float px in new[] { -1.1f, 1.1f })
        foreach (float pz in new[] { -0.55f, 0.55f })
          WorldGen.Box(g.transform, 0.1f, 2.3f, 0.1f, woodM, px, 1.15f, pz);
      var canopy = WorldGen.Box(g.transform, 2.7f, 0.06f, 1.7f, canopyM, 0f, 2.35f, 0f, 0f, false);
      canopy.transform.localRotation = Quaternion.Euler(10.3f, 0f, 0f);
      uint[] goods = { 0xd9583b, 0xe8a83c, 0x7fae4a, 0xc97fae, 0xe8d24a };
      for (int i = 0; i < 5; i++)
        WorldGen.Box(g.transform, 0.24f, 0.24f, 0.24f, M(goods[rnd.Int(0, goods.Length)]),
          rnd.Range(-0.9f, 0.9f), 1f, rnd.Range(-0.4f, 0.4f), rnd.Range(0f, 90f), false);
    }

    /** Дом по периметру рыночной площади, окном внутрь. */
    static void PlazaHouse(float x, float z, float h, Material m) {
      WorldGen.Box(world, 6.6f, h, 6f, m, x, h / 2f, z);
      WorldGen.Box(world, 7.1f, 0.5f, 6.5f, roofM, x, h + 0.2f, z);
      float fz = z > -30f ? z - 3.03f : z + 3.03f;
      WorldGen.Box(world, 0.7f, 0.9f, 0.08f, winM, x, h * 0.4f, fz);
      Obstacles.Add(x - 3.3f, x + 3.3f, z - 3f, z + 3f);
    }

    /** Свинарник на задворках: загон из заборов + свиньи + голубь. */
    static void PigPen(float px, float pz, int pigs) {
      float x0 = px - 2.2f;
      float x1 = px + 2.2f;
      float z0 = pz - 2f;
      float z1 = pz + 2f;
      FenceRun(x0, z0, x1, z0, woodM);
      FenceRun(x0, z1, x1, z1, woodM);
      FenceRun(x0, z0, x0, z1, woodM);
      FenceRun(x1, z0, x1, z1, woodM);
      Obstacles.Add(x0 - 0.2f, x1 + 0.2f, z0 - 0.2f, z0 + 0.2f);
      Obstacles.Add(x0 - 0.2f, x1 + 0.2f, z1 - 0.2f, z1 + 0.2f);
      Obstacles.Add(x0 - 0.2f, x0 + 0.2f, z0 - 0.2f, z1 + 0.2f);
      Obstacles.Add(x1 - 0.2f, x1 + 0.2f, z0 - 0.2f, z1 + 0.2f);
      for (int i = 0; i < pigs; i++) {
        var p = MakePig();
        p.transform.SetParent(world, false);
        p.transform.localPosition = new Vector3(px + rnd.Range(-1.2f, 1.2f), 0f, pz + rnd.Range(-1f, 1f));
        p.transform.localRotation = Quaternion.Euler(0f, rnd.Range(0f, 360f), 0f);
      }
      Chicken(px, pz - 3.2f, true, 0.7f);
    }

    /** Табличка с текстом: доска, рамка и TextMesh (порт makeTextSign). */
    static void TextSign(string text, float w, float h, float x, float y, float z, float yawDeg) {
      var g = new GameObject("~sign");
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, y, z);
      g.transform.localRotation = Quaternion.Euler(0f, yawDeg, 0f);
      WorldGen.Box(g.transform, w, h, 0.08f, signM, 0f, 0f, 0f);
      WorldGen.Box(g.transform, w, 0.08f, 0.09f, frameM, 0f, h / 2f - 0.05f, 0.005f);
      WorldGen.Box(g.transform, w, 0.08f, 0.09f, frameM, 0f, -h / 2f + 0.05f, 0.005f);
      WorldGen.Box(g.transform, 0.08f, h, 0.09f, frameM, -w / 2f + 0.05f, 0f, 0.005f);
      WorldGen.Box(g.transform, 0.08f, h, 0.09f, frameM, w / 2f - 0.05f, 0f, 0.005f);
      var tgo = new GameObject("~signText");
      tgo.transform.SetParent(g.transform, false);
      tgo.transform.localPosition = new Vector3(0f, 0f, 0.07f);
      var tm = tgo.AddComponent<TextMesh>();
      tm.text = text;
      tm.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
      tm.fontSize = 64;
      tm.characterSize = 0.1f;
      tm.anchor = TextAnchor.MiddleCenter;
      tm.alignment = TextAlignment.Center;
      tm.color = new Color32(0xff, 0xe8, 0x9a, 0xff);
      tgo.GetComponent<MeshRenderer>().sharedMaterial = tm.font.material;
    }

    // ============================================================
    // ТЕЛЕГА, ЛОШАДЬ, СВИНЬИ (порт makeCart/makeHorse/makePig)
    // ============================================================

    /** Телега со свиньями и лошадью. track: добавлять ли свиней в ScenePigs. */
    static GameObject PlaceCart(float x, float z, float yawRad, bool nightLantern, bool track = true) {
      var g = MakeCart(nightLantern, track);
      g.transform.SetParent(world, false);
      g.transform.localPosition = new Vector3(x, 0f, z);
      g.transform.localRotation = Quaternion.Euler(0f, yawRad * Mathf.Rad2Deg, 0f);
      return g;
    }

    static GameObject MakeCart(bool nightLantern, bool track) {
      const float FLOOR = 0.72f;
      var g = new GameObject("~cart");

      // настил из досок со щелями
      for (int i = 0; i < 6; i++)
        WorldGen.Box(g.transform, 1.7f, 0.07f, 0.34f, plankM, 0f, FLOOR - 0.035f, -0.97f + i * 0.41f, 0f, false);
      // рама под настилом
      WorldGen.Box(g.transform, 1.82f, 0.16f, 2.5f, darkM, 0f, FLOOR - 0.15f, 0.15f, 0f, false);
      // борта: по две доски с каждой стороны
      foreach (float sx in new[] { -0.88f, 0.88f }) {
        WorldGen.Box(g.transform, 0.07f, 0.34f, 2.5f, plankM, sx, FLOOR + 0.17f, 0.15f, 0f, false);
        WorldGen.Box(g.transform, 0.07f, 0.26f, 2.5f, plankM, sx, FLOOR + 0.47f, 0.15f, 0f, false);
      }
      // задний борт выше, передний откидной ниже
      WorldGen.Box(g.transform, 1.6f, 0.5f, 0.07f, plankM, 0f, FLOOR + 0.28f, 1.43f, 0f, false);
      WorldGen.Box(g.transform, 1.6f, 0.34f, 0.07f, plankM, 0f, FLOOR + 0.2f, -1.1f, 0f, false);
      // угловые столбики
      foreach (float px in new[] { -0.88f, 0.88f })
        foreach (float pz in new[] { -1.1f, 1.43f })
          WorldGen.Box(g.transform, 0.12f, 0.75f, 0.12f, darkM, px, FLOOR + 0.37f, pz, 0f, false);

      // скамья возницы на передке
      WorldGen.Box(g.transform, 1.3f, 0.09f, 0.42f, plankM, 0f, FLOOR + 0.55f, -0.72f, 0f, false);
      foreach (float bx in new[] { -0.52f, 0.52f })
        WorldGen.Box(g.transform, 0.09f, 0.44f, 0.34f, darkM, bx, FLOOR + 0.3f, -0.72f, 0f, false);

      // оси
      WorldGen.Box(g.transform, 2f, 0.09f, 0.09f, darkM, 0f, 0.55f, -0.75f, 0f, false);
      WorldGen.Box(g.transform, 2f, 0.09f, 0.09f, darkM, 0f, 0.55f, 0.85f, 0f, false);

      // колёса (цилиндры — как колёса машин в WorldGen.cs)
      foreach (float wx in new[] { -0.95f, 0.95f })
        foreach (float wz in new[] { -0.75f, 0.85f }) {
          var w = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
          w.transform.SetParent(g.transform, false);
          w.transform.localScale = new Vector3(1.04f, 0.09f, 1.04f);
          w.transform.localPosition = new Vector3(wx, 0.55f, wz);
          w.transform.localRotation = Quaternion.Euler(0f, 0f, 90f);
          w.GetComponent<Renderer>().sharedMaterial = ironM;
        }

      // оглобли к лошади + ярмо поперёк хомута
      foreach (float sx in new[] { -0.5f, 0.5f }) {
        var shaft = WorldGen.Box(g.transform, 0.08f, 0.08f, 1.6f, woodM, sx, 0.85f, -1.9f, 0f, false);
        shaft.transform.localRotation = Quaternion.Euler(6.9f, 0f, 0f);
      }
      WorldGen.Box(g.transform, 1.2f, 0.09f, 0.09f, darkM, 0f, 1.5f, -2.3f, 0f, false);

      // фонарь на угловом столбике (ночью — с реальным светом)
      WorldGen.Box(g.transform, 0.14f, 0.2f, 0.14f, lampM, 0.88f, FLOOR + 0.95f, 1.43f, 0f, false);
      if (nightLantern) {
        var lgo = new GameObject("~cartLight");
        lgo.transform.SetParent(g.transform, false);
        lgo.transform.localPosition = new Vector3(0.88f, FLOOR + 0.95f, 1.43f);
        var l = lgo.AddComponent<Light>();
        l.type = LightType.Point;
        l.color = HexColor(0xffc060);
        l.range = 8f;
        l.intensity = 1f;
      }

      // груз: стог сена, мешки, бочка
      WorldGen.Box(g.transform, 1f, 0.5f, 0.75f, strawM, -0.35f, FLOOR + 0.2f, -0.4f, 0f, false);
      WorldGen.Box(g.transform, 0.42f, 0.5f, 0.42f, sackM, 0.45f, FLOOR + 0.18f, 0.6f, 0f, false);
      WorldGen.Box(g.transform, 0.42f, 0.5f, 0.42f, sackM, 0.2f, FLOOR + 0.18f, 0.95f, 0f, false);
      WorldGen.Box(g.transform, 0.4f, 0.42f, 0.4f, woodM, -0.55f, FLOOR + 0.21f, 0.95f, 0f, false);

      // лошадь впереди (порт makeHorse)
      var horse = new GameObject("~horse");
      horse.transform.SetParent(g.transform, false);
      horse.transform.localPosition = new Vector3(0f, 0f, -2.6f);
      var brownM = M(0x8a5a30);
      var horseDarkM = M(0x4a2f18);
      WorldGen.Box(horse.transform, 0.62f, 0.72f, 1.7f, brownM, 0f, 1.25f, 0f, 0f, false);
      var neck = WorldGen.Box(horse.transform, 0.3f, 0.7f, 0.34f, brownM, 0f, 1.85f, -0.75f, 0f, false);
      neck.transform.localRotation = Quaternion.Euler(28.6f, 0f, 0f);
      WorldGen.Box(horse.transform, 0.26f, 0.34f, 0.6f, brownM, 0f, 2.15f, -1.15f, 0f, false);
      WorldGen.Box(horse.transform, 0.1f, 0.5f, 0.5f, horseDarkM, 0f, 1.95f, -0.62f, 0f, false);
      var tail = WorldGen.Box(horse.transform, 0.12f, 0.6f, 0.14f, horseDarkM, 0f, 1.05f, 0.95f, 0f, false);
      tail.transform.localRotation = Quaternion.Euler(17.2f, 0f, 0f);
      foreach (float lx in new[] { -0.2f, 0.2f })
        foreach (float lz in new[] { -0.6f, 0.6f })
          WorldGen.Box(horse.transform, 0.14f, 0.9f, 0.16f, horseDarkM, lx, 0.45f, lz, 0f, false);

      // три свиньи на настиле — их отдаём наружу через ScenePigs
      var spots = new[] { new Vector2(-0.15f, 0.2f), new Vector2(0.45f, 0.15f), new Vector2(0.1f, 0.6f) };
      foreach (var sp in spots) {
        var p = MakePig();
        p.transform.SetParent(g.transform, false);
        p.transform.localPosition = new Vector3(sp.x, FLOOR, sp.y);
        p.transform.localRotation = Quaternion.Euler(0f, rnd.Range(0f, 360f), 0f);
        if (track) ScenePigs.Add(p);
      }
      return g;
    }

    /** Свинья из кубов (порт makePig, габариты как у свиней из Pigs.cs). */
    static GameObject MakePig() {
      var g = new GameObject("~pig");
      var pinkM = M(0xf2a7b3);
      var pigDarkM = M(0xd98a9a);
      WorldGen.Box(g.transform, 0.5f, 0.42f, 0.72f, pinkM, 0f, 0.4f, 0f);
      WorldGen.Box(g.transform, 0.34f, 0.32f, 0.34f, pinkM, 0f, 0.52f, 0.46f);
      WorldGen.Box(g.transform, 0.16f, 0.12f, 0.1f, pigDarkM, 0f, 0.5f, 0.66f);
      foreach (float ex in new[] { -0.12f, 0.12f })
        WorldGen.Box(g.transform, 0.09f, 0.09f, 0.05f, pigDarkM, ex, 0.7f, 0.42f);
      foreach (float lx in new[] { -0.16f, 0.16f })
        foreach (float lz in new[] { -0.24f, 0.24f })
          WorldGen.Box(g.transform, 0.11f, 0.2f, 0.11f, pigDarkM, lx, 0.1f, lz);
      WorldGen.Box(g.transform, 0.05f, 0.05f, 0.14f, pigDarkM, 0f, 0.5f, -0.4f);
      return g;
    }
  }
}

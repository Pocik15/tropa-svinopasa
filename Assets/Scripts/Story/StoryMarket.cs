using UnityEngine;
using System.Collections.Generic;

namespace Tropa {
  /** Сцена «Базар»: подход к купцу, торг — честная продажа свиньи,
   *  афера с «мешком свиней» или отказ от сделки.
   *  Порт src/game/market.ts + логика выбора купца из panels.ts (pickChoice).
   *  Купца и площадь ставит строитель сцены; Choice3 даёт все три варианта,
   *  как в оригинальной панели showChoice('merchant'). */
  public static class StoryMarket {
    /** Фазы сцены. */
    enum Phase {
      Walk,        // подходим к купцу
      Talk,        // идёт диалог marketDialog (Tick не зовётся — кампания занята диалогом)
      Choose,      // открыта панель выбора (решают колбэки)
      AfterTrade,  // сделка/отказ состоялись, ждём пока игрок отойдёт
      GoChase      // афера принята — после диалога бегство
    }

    static bool active;     // сцена запущена
    static bool finished;   // переход выполнен
    static bool marketMet;  // купец уже позвал на текущем подходе
    static Phase phase;

    /** Вход в сцену. Координатор зовёт при переходе в St.Market (после MarketBuild). */
    public static void Begin() {
      active = true;
      finished = false;
      marketMet = false;
      phase = Phase.Walk;
    }

    /** Кадр сцены. Координатор зовёт каждый Update, пока нет оверлеев. */
    public static void Tick() {
      if (!active || finished) return;

      if (Campaign.DialogOpen) return;

      // границы площади (walkUpdate(dt, -68, 6): x -13..13)
      float cx = Mathf.Clamp(Player.X, -13f, 13f);
      float cz = Mathf.Clamp(Player.Z, -68f, 6f);
      if (cx != Player.X || cz != Player.Z) Player.SetPos(cx, cz, Player.Yaw);

      // купец зовёт у шатра; отошёл севернее -34 — можно подойти заново
      if (Player.Z > -34f) marketMet = false;
      if (phase == Phase.Walk && Player.Z < -36f && !marketMet) {
        marketMet = true;
        phase = Phase.Talk;
        Play(DialogsData.Market);
        return;
      }

      // диалог закончен — купец ждёт ответа (все три варианта, как в оригинале)
      if (phase == Phase.Talk) {
        phase = Phase.Choose;
        Campaign.Choice3(DialogsData.MarketChoiceTitle, DialogsData.MarketChoice, new System.Action[] {
          SellHonest,
          Cheat,
          Refuse
        });
        return;
      }

      // после продажи/отказа: поговорили и разошлись (можно подойти снова)
      if (phase == Phase.AfterTrade) {
        phase = Phase.Walk;
        return;
      }

      // афера принята — купцова охрана уже бежит
      if (phase == Phase.GoChase) {
        finished = true;
        Campaign.Next(Campaign.St.Chase);
        return;
      }
    }

    /** Вариант 1: честная продажа свиньи за 40 (в оригинале 'pay'). */
    static void SellHonest() {
      phase = Phase.AfterTrade;
      if (Campaign.Pigs > 1) {
        Campaign.Pigs--;
        Campaign.Money += 40f;
        RemoveLastScenePig();
        Campaign.Float("+40 рублей", "#ffe08a");
        Play(DialogsData.Sold);
      } else {
        // последнюю свинью не отдаём (в оригинале lastPigDialog)
        Play(DialogsData.LastPig);
      }
    }

    /** Вариант 2: пустой «мешок свиней» за 100 (в оригинале 'give'). */
    static void Cheat() {
      Campaign.Money += 100f;
      Campaign.Float("+100 рублей", "#ffe08a");
      phase = Phase.GoChase;
      Play(DialogsData.Cheat);
    }

    /** Вариант 3: отказаться от сделки (в оригинале 'refuse'). */
    static void Refuse() {
      phase = Phase.AfterTrade;
      Play(DialogsData.Leave);
    }

    /** Убирает последнюю свинью из телеги (визуал ведёт строитель сцены). */
    static void RemoveLastScenePig() {
      List<GameObject> pigs = StoryScenes.ScenePigs;
      if (pigs != null && pigs.Count > 0) {
        GameObject p = pigs[pigs.Count - 1];
        pigs.RemoveAt(pigs.Count - 1);
        if (p != null) UnityUtil.Destroy(p);
      }
    }

    /** Ставит очередь реплик диалога (тексты — DialogsData). */
    static void Play(DialogLine[] lines) {
      for (int i = 0; i < lines.Length; i++) {
        Campaign.Dialog(lines[i].Who, lines[i].Text);
      }
    }
  }
}

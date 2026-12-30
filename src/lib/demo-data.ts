import type { RawPlanJson, TrainingZonesGuide, RaceTarget } from './types';
import { addDays } from './timezone';

/**
 * 100% synthetic demo dataset for public previews, local onboarding, and CI tests.
 * Contains ZERO private user data, ZERO real race plans, and ZERO personal health logs.
 */
export function buildSyntheticDemoPlan(startDate = '2027-01-04'): RawPlanJson {
  const days: RawPlanJson['days'] = [];
  const weeks: RawPlanJson['weeks'] = [
    {
      week: 1,
      title: '示範週一：建立有氧基礎',
      note: '此為公開示範課表（合成資料），實際使用請於匯入頁上傳您的私人課表。',
      minutes: 425,
      limit: 600,
    },
    {
      week: 2,
      title: '示範週二：耐力與轉跑適應',
      note: '週末練習騎乘補給與騎後短轉跑，觀察心率漂移與腿部體感。',
      minutes: 510,
      limit: 600,
    },
    {
      week: 3,
      title: '示範週三：專項模擬驗收',
      note: '長騎與連游測試，測試比賽裝備與每小時碳水補給節奏。',
      minutes: 545,
      limit: 600,
    },
    {
      week: 4,
      title: '示範週四：減量與目標賽事',
      note: '大幅降低總量、維持輕快頻率，週日為示範賽事日。',
      minutes: 155,
      limit: 600,
    },
  ];

  type DaySpec = {
    eveningClass: boolean;
    rest: boolean;
    sessions: Array<{
      type: RawPlanJson['days'][0]['sessions'][0]['type'];
      minutes: number | null;
      description: string;
      slot: RawPlanJson['days'][0]['sessions'][0]['slot'];
      optional: boolean;
    }>;
  };

  const templates: DaySpec[] = [
    // Week 1 (425 min)
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 40, description: '晨泳 40 分　技術 8×100', slot: 'morning', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'run', minutes: 60, description: '跑步 60 分　T 4×5分', slot: 'flexible', optional: false },
        { type: 'strength', minutes: 15, description: '肌力 15 分', slot: 'flexible', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 45, description: '晨泳 45 分　耐力 3×400', slot: 'morning', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'run', minutes: 50, description: '跑步 50 分　E', slot: 'morning', optional: false },
      ],
    },
    { eveningClass: false, rest: true, sessions: [] },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 120, description: '單車 120 分　Z', slot: 'flexible', optional: false },
        { type: 'brick_run', minutes: 20, description: '轉跑 20 分', slot: 'after_bike', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'run', minutes: 75, description: '跑步 75 分　E', slot: 'flexible', optional: false },
      ],
    },
    // Week 2 (510 min)
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 45, description: '晨泳 45 分　技術 10×100', slot: 'morning', optional: false },
        { type: 'strength', minutes: 15, description: '晚間肌力 15 分', slot: 'evening', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 65, description: '單車 65 分　甜點 3×8分', slot: 'flexible', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 55, description: '晨泳 55 分　耐力 4×400', slot: 'morning', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'run', minutes: 55, description: '跑步 55 分　含穩跑 20分', slot: 'morning', optional: false },
      ],
    },
    { eveningClass: false, rest: true, sessions: [] },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 165, description: '單車 165 分　含 P 3×25分', slot: 'flexible', optional: false },
        { type: 'brick_run', minutes: 25, description: '轉跑 25 分', slot: 'after_bike', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'open_water', minutes: 35, description: '開放水域 35 分　練抬頭定位', slot: 'morning', optional: false },
        { type: 'run', minutes: 50, description: '跑步 50 分　E 可省', slot: 'flexible', optional: true },
      ],
    },
    // Week 3 (545 min)
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 45, description: '晨泳 45 分　技術 8×100', slot: 'morning', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 60, description: '單車 60 分　Z 含 P 2×12分', slot: 'flexible', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'run', minutes: 45, description: '跑步 45 分　E＋4 趟加速', slot: 'morning', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 75, description: '晨泳 75 分　連游 2500 m', slot: 'morning', optional: false },
      ],
    },
    { eveningClass: false, rest: true, sessions: [] },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 210, description: '單車 210 分　含 P 3×40分', slot: 'flexible', optional: false },
        { type: 'brick_run', minutes: 30, description: '轉跑 30 分', slot: 'after_bike', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'open_water', minutes: 40, description: '開放水域 40 分　連續游與定位', slot: 'morning', optional: false },
        { type: 'run', minutes: 40, description: '跑步 40 分　E 可省', slot: 'flexible', optional: true },
      ],
    },
    // Week 4 (155 min + race)
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'pool', minutes: 35, description: '晨泳 35 分　放鬆 6×100', slot: 'morning', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 45, description: '單車 45 分　含 P 2×8分', slot: 'flexible', optional: false },
      ],
    },
    {
      eveningClass: true,
      rest: false,
      sessions: [
        { type: 'run', minutes: 35, description: '跑步 35 分　E＋3 趟加速', slot: 'morning', optional: false },
      ],
    },
    { eveningClass: true, rest: true, sessions: [] },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'run', minutes: 20, description: '跑步 20 分　喚醒，可休', slot: 'flexible', optional: true },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'bike', minutes: 20, description: '單車 20 分　裝備檢查與輕轉', slot: 'flexible', optional: false },
      ],
    },
    {
      eveningClass: false,
      rest: false,
      sessions: [
        { type: 'triathlon', minutes: null, description: '正賽 　示範 113 標鐵模擬賽', slot: 'flexible', optional: false },
      ],
    },
  ];

  templates.forEach((spec, idx) => {
    const date = addDays(startDate, idx);
    const week = Math.floor(idx / 7) + 1;
    days.push({
      date,
      week,
      eveningClass: spec.eveningClass,
      rest: spec.rest,
      sessions: spec.sessions.map((s, sIdx) => ({
        id: `${date}-${sIdx + 1}`,
        ...s,
      })),
    });
  });

  return {
    timezone: 'Asia/Taipei',
    weeks,
    days,
  };
}

export const SYNTHETIC_DEMO_CONTEXT_MD = `# 示範運動員背景（合成資料）
時區 Asia/Taipei。此為公開展示與自動化測試使用的合成設定檔。
週訓練上限 10 小時（不含正賽），接受雙練，週三與週四晚上通常安排進修課程不排晚練。
週五優先休息，漏課不疊加到隔天。單車 FTP 示範值 190 W，跑步輕鬆配速約 5:15–5:45/km。
`;

export const SYNTHETIC_DEMO_ZONES: TrainingZonesGuide = {
  generalNote: '此為示範強度指引。實際使用請於設定頁修改或匯入您的個人訓練強度參考檔。',
  run: 'E 輕鬆 5:15–5:45/km（能聊天）；穩跑 4:45–5:00/km；M 馬拉松配速 4:25–4:35/km；T 閾值 4:10–4:20/km。品質課前慢跑 15 分暖身、後慢跑 10 分收操，組間慢跑 2–3 分。',
  bike: '示範 FTP 190 W。輕轉 90–105 W；Z 有氧 110–130 W；P 比賽試騎 125–138 W；甜點區 165–175 W。先暖身 10 分，組間輕轉 4–5 分，收操 5 分。',
  swim: '先慢游 200 m 暖身，100 m 組休 20 秒，長組休 30–45 秒。耐力課保留餘力，時間到即收操。',
  openWater: '限合法且有救生戒護水域，與泳伴同行。水況不佳改泳池同時間。',
  strength: '分腿蹲、髖鉸鏈、提踵各 8–10 次，側棒式每側 25 秒，1–2 輪保留餘力。',
  adjustmentRules: '連兩天疲勞或睡眠不足先刪選修與第二堂，局部疼痛影響動作即停止並尋求專業評估，漏課不補。',
  raceNotes: [
    {
      date: '2027-01-31',
      title: '示範 113 標鐵模擬賽',
      summary: '示範賽事：前段控制心率與功率，練習每小時 50–65 g 碳水補給。',
    },
  ],
};

export const SYNTHETIC_DEMO_RACE_TARGETS: RaceTarget[] = [
  {
    id: 'demo-race-1',
    name: '示範 113 鐵人模擬賽',
    date: '2027-01-31',
    type: 'triathlon',
    goalText: '安全完賽（示範目標）',
  },
];

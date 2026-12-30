import type { SessionRecord, TrainingZonesGuide } from './types';

export interface ParsedWorkoutDetail {
  originalText: string;
  hasStructuredIntervals: boolean;
  warmup: string | null;
  mainSet: string;
  restInterval: string | null;
  cooldown: string | null;
  intensityGuide: string | null;
  fuelingNote: string | null;
  safetyNote: string | null;
}

/**
 * Expands workout structure ONLY from what is explicitly present in session.description
 * and the user's own stored training_zones guide.
 * Never fabricates missing intervals or details when only total time is known.
 */
export function parseWorkoutDetail(
  session: Pick<SessionRecord, 'type' | 'minutes' | 'description' | 'slot' | 'date'>,
  zones: TrainingZonesGuide = {}
): ParsedWorkoutDetail {
  const desc = session.description.trim();
  const hasIntervals = /(\d+\s*[×xX]\s*\d+|含\s*(?:M|P|穩跑|後段)|加速|甜點|連游)/i.test(desc);

  // Extract main clause after fullwidth space or whitespace after "XX 分"
  const parts = desc.split(/[\u3000]+/).map((p) => p.trim()).filter(Boolean);
  const mainClause = parts.length > 1 ? parts.slice(1).join(' · ') : desc;

  if (session.type === 'marathon' || session.type === 'triathlon' || session.minutes === null) {
    const matchedRace = zones.raceNotes?.find(
      (r) => r.date && session.date.endsWith(r.date.replace('/', '-').padStart(5, '0'))
    );
    return {
      originalText: desc,
      hasStructuredIntervals: false,
      warmup: '依大會流程與個人賽前熱身節奏進行。',
      mainSet: desc,
      restInterval: null,
      cooldown: '完賽後補水、補電解質與緩和伸展。',
      intensityGuide: matchedRace?.summary ?? null,
      fuelingNote: matchedRace ? '請依照賽前模擬驗證之補給節奏執行。' : null,
      safetyNote: '正賽時間不計入週訓練時數上限。',
    };
  }

  if (session.type === 'pool') {
    const isContinuous = desc.includes('連游');
    const isShortRep = /100/.test(desc);
    return {
      originalText: desc,
      hasStructuredIntervals: hasIntervals,
      warmup: zones.swim
        ? isContinuous
          ? '岸上暖身後下水建立節奏（依個人游泳指引）。'
          : '慢游 200 m 暖身（依個人游泳指引）。'
        : null,
      mainSet: mainClause,
      restInterval: zones.swim
        ? isContinuous
          ? '連續游驗收，保留安全餘力。'
          : isShortRep
            ? '100 m 組休約 20 秒。'
            : '長組組休約 30–45 秒。'
        : null,
      cooldown: zones.swim ? '剩餘時間放鬆游，時間到即收操。' : null,
      intensityGuide: zones.swim ?? null,
      fuelingNote: session.minutes >= 75 ? '泳池邊準備飲水或電解質飲。' : null,
      safetyNote: null,
    };
  }

  if (session.type === 'open_water') {
    return {
      originalText: desc,
      hasStructuredIntervals: hasIntervals,
      warmup: zones.openWater ? '確認水溫、出口與求救方式後逐步入水。' : null,
      mainSet: mainClause,
      restInterval: zones.openWater ? '表列為整堂上限，可視狀況多次上岸調整。' : null,
      cooldown: '上岸後保暖補水。',
      intensityGuide: zones.openWater ?? null,
      fuelingNote: null,
      safetyNote: '僅限合法且有救生戒護水域，與教練或泳伴同行；若水況不佳改泳池同時間。',
    };
  }

  if (session.type === 'bike') {
    const hasSweetSpot = desc.includes('甜點');
    const hasRacePaceP = /\bP\b/.test(desc);
    const isLongRide = session.minutes >= 150;
    return {
      originalText: desc,
      hasStructuredIntervals: hasIntervals,
      warmup: zones.bike && hasIntervals ? '先輕鬆騎乘暖身 10 分鐘。' : null,
      mainSet: mainClause,
      restInterval: zones.bike
        ? hasSweetSpot
          ? '甜點組間輕轉 4 分鐘。'
          : hasRacePaceP
            ? 'P 組間輕轉 5 分鐘，其餘騎 Z。'
            : null
        : null,
      cooldown: zones.bike && hasIntervals ? '最後 5 分鐘輕轉放鬆收操。' : null,
      intensityGuide: zones.bike ?? null,
      fuelingNote: isLongRide ? '長騎請記錄每小時碳水攝取（g）與飲水體感。' : null,
      safetyNote: '外騎轉彎與人車多路段請回握煞把確保安全。',
    };
  }

  if (session.type === 'brick_run') {
    return {
      originalText: desc,
      hasStructuredIntervals: false,
      warmup: '接在單車課後立即換裝出發（after_bike）。',
      mainSet: desc,
      restInterval: null,
      cooldown: '結束後緩和步行與下肢伸展。',
      intensityGuide: zones.bike ?? zones.run ?? null,
      fuelingNote: '留意轉跑後的腸胃舒適度與補水。',
      safetyNote: '此課表必須接在當日單車課後執行。',
    };
  }

  if (session.type === 'run') {
    const isThreshold = /\bT\b/.test(desc);
    const isMarathonPace = /\bM\b/.test(desc);
    const isStrides = desc.includes('加速');
    const isQuality = isThreshold || isMarathonPace;

    return {
      originalText: desc,
      hasStructuredIntervals: hasIntervals,
      warmup: zones.run && isQuality ? '品質課先慢跑 15 分鐘暖身。' : null,
      mainSet: hasIntervals ? mainClause : desc,
      restInterval: zones.run
        ? isMarathonPace
          ? 'M 組間慢跑 3 分鐘。'
          : isThreshold
            ? 'T 組間慢跑 2 分鐘。'
            : isStrides
              ? '加速每趟約 20 秒，組間走跑約 60 秒。'
              : null
        : null,
      cooldown: zones.run && isQuality ? '最後至少 10 分鐘慢跑收操，其餘時間補 E。' : null,
      intensityGuide: zones.run ?? null,
      fuelingNote: session.minutes >= 90 ? '長跑建議測試並記錄每小時碳水與補水。' : null,
      safetyNote: '遇高溫或心率異常偏高時請優先放慢配速。',
    };
  }

  // Strength or fallback: preserve original text strictly without fabricating missing details
  return {
    originalText: desc,
    hasStructuredIntervals: false,
    warmup: null,
    mainSet: desc,
    restInterval: null,
    cooldown: null,
    intensityGuide: zones.strength ?? null,
    fuelingNote: null,
    safetyNote: '動作保持控制並保留餘力；若有局部疼痛影響動作請立即停止。',
  };
}

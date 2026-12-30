'use client';

import { Bike, Dumbbell, Footprints, Trophy, Waves } from 'lucide-react';
import { getDisciplineGroup } from '@/lib/types';

export interface DisciplineStyle {
  label: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  dotColor: string;
  barColor: string;
}

export function getDisciplineMeta(type: string): DisciplineStyle {
  switch (type) {
    case 'pool':
      return {
        label: '泳池游泳',
        bgClass: 'bg-sky-50',
        textClass: 'text-sky-700',
        borderClass: 'border-sky-200',
        dotColor: '#0284C7',
        barColor: '#0284C7',
      };
    case 'open_water':
      return {
        label: '開放水域',
        bgClass: 'bg-sky-50',
        textClass: 'text-sky-800',
        borderClass: 'border-sky-300',
        dotColor: '#0369A1',
        barColor: '#0284C7',
      };
    case 'bike':
      return {
        label: '單車',
        bgClass: 'bg-emerald-50',
        textClass: 'text-emerald-700',
        borderClass: 'border-emerald-200',
        dotColor: '#059669',
        barColor: '#059669',
      };
    case 'brick_run':
      return {
        label: '騎後轉跑',
        bgClass: 'bg-orange-50',
        textClass: 'text-orange-700',
        borderClass: 'border-orange-200',
        dotColor: '#EA580C',
        barColor: '#EA580C',
      };
    case 'run':
      return {
        label: '跑步',
        bgClass: 'bg-orange-50',
        textClass: 'text-orange-700',
        borderClass: 'border-orange-200',
        dotColor: '#EA580C',
        barColor: '#EA580C',
      };
    case 'strength':
      return {
        label: '肌力',
        bgClass: 'bg-violet-50',
        textClass: 'text-violet-700',
        borderClass: 'border-violet-200',
        dotColor: '#7C3AED',
        barColor: '#7C3AED',
      };
    case 'marathon':
      return {
        label: '馬拉松正賽',
        bgClass: 'bg-orange-100',
        textClass: 'text-orange-900',
        borderClass: 'border-orange-300',
        dotColor: '#C2410C',
        barColor: '#EA580C',
      };
    case 'triathlon':
      return {
        label: '三鐵正賽',
        bgClass: 'bg-orange-100',
        textClass: 'text-orange-900',
        borderClass: 'border-orange-300',
        dotColor: '#C2410C',
        barColor: '#EA580C',
      };
    default:
      return {
        label: type || '訓練',
        bgClass: 'bg-slate-100',
        textClass: 'text-slate-700',
        borderClass: 'border-slate-200',
        dotColor: '#475569',
        barColor: '#475569',
      };
  }
}

export function DisciplineIcon({ type, className = 'w-3.5 h-3.5' }: { type: string; className?: string }) {
  const grp = getDisciplineGroup(type);
  if (grp === 'swim') return <Waves className={className} aria-hidden="true" />;
  if (grp === 'bike') return <Bike className={className} aria-hidden="true" />;
  if (grp === 'strength') return <Dumbbell className={className} aria-hidden="true" />;
  if (grp === 'race') return <Trophy className={className} aria-hidden="true" />;
  return <Footprints className={className} aria-hidden="true" />;
}

export function DisciplineBadge({ type, compact = false }: { type: string; compact?: boolean }) {
  const meta = getDisciplineMeta(type);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${meta.bgClass} ${meta.textClass} ${meta.borderClass} ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'
      }`}
    >
      <DisciplineIcon type={type} className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      <span>{meta.label}</span>
    </span>
  );
}

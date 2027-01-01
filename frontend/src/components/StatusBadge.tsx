import React from 'react';
import type { Lang } from '../lib/i18n';
import {
  householdStatusLabel,
  alertStatusLabel,
  taskStatusLabel,
  severityLabel,
} from '../lib/statusLabels';

export const HouseholdStatusBadge: React.FC<{ status: string; lang?: Lang }> = ({
  status,
  lang = 'English',
}) => {
  const styles: Record<string, string> = {
    'Confirmed Safe': 'bg-emerald-50 text-emerald-800 border-emerald-200',
    'Assistance Required': 'bg-red-50 text-red-800 border-red-200',
    'No Response': 'bg-amber-50 text-amber-900 border-amber-300',
    'Not Yet Contacted': 'bg-blue-50 text-blue-800 border-blue-200',
  };
  const dotColors: Record<string, string> = {
    'Confirmed Safe': 'bg-emerald-600',
    'Assistance Required': 'bg-red-600',
    'No Response': 'bg-amber-500',
    'Not Yet Contacted': 'bg-blue-600',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${dotColors[status] || 'bg-slate-400'}`} />
      <span>{householdStatusLabel(status, lang)}</span>
    </span>
  );
};

export const SeverityBadge: React.FC<{ severity: string; lang?: Lang }> = ({
  severity,
  lang = 'English',
}) => {
  const styles: Record<string, string> = {
    High: 'bg-red-50 text-red-800 border-red-200',
    Critical: 'bg-red-100 text-red-900 border-red-300',
    Medium: 'bg-amber-50 text-amber-900 border-amber-200',
    Low: 'bg-teal-50 text-teal-800 border-teal-200',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
        styles[severity] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {severityLabel(severity, lang)}
    </span>
  );
};

export const AlertStatusBadge: React.FC<{ status: string; lang?: Lang }> = ({
  status,
  lang = 'English',
}) => {
  const styles: Record<string, string> = {
    Draft: 'bg-slate-100 text-slate-700 border-slate-200',
    'Authority Review': 'bg-amber-50 text-amber-900 border-amber-200',
    Approved: 'bg-blue-50 text-blue-800 border-blue-200',
    Published: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Cancelled: 'bg-slate-200 text-slate-700 border-slate-300',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {alertStatusLabel(status, lang)}
    </span>
  );
};

export const TaskStatusBadge: React.FC<{ status: string; lang?: Lang }> = ({
  status,
  lang = 'English',
}) => {
  const styles: Record<string, string> = {
    Pending: 'bg-amber-50 text-amber-900 border-amber-200',
    Accepted: 'bg-blue-50 text-blue-800 border-blue-200',
    'On the Way': 'bg-indigo-50 text-indigo-800 border-indigo-200',
    Reached: 'bg-purple-50 text-purple-800 border-purple-200',
    'In Progress': 'bg-teal-50 text-teal-800 border-teal-200',
    Completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    Escalated: 'bg-red-50 text-red-800 border-red-300',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {taskStatusLabel(status, lang)}
    </span>
  );
};

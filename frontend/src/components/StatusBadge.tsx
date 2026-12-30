import React from 'react';

export const HouseholdStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const styles: Record<string, string> = {
    'Confirmed Safe': 'bg-[#4CAF88]/15 text-[#2d8562] border-[#4CAF88]/30',
    'Assistance Required': 'bg-[#E46B6B]/15 text-[#b83e3e] border-[#E46B6B]/30',
    'No Response': 'bg-[#F4A340]/15 text-[#b86d14] border-[#F4A340]/30',
    'Not Yet Contacted': 'bg-[#3978D5]/15 text-[#2658a6] border-[#3978D5]/30',
  };
  const dotColors: Record<string, string> = {
    'Confirmed Safe': 'bg-[#4CAF88]',
    'Assistance Required': 'bg-[#E46B6B]',
    'No Response': 'bg-[#F4A340]',
    'Not Yet Contacted': 'bg-[#3978D5]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border whitespace-nowrap ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      <span className={`w-2 h-2 rounded-full ${dotColors[status] || 'bg-slate-400'}`} />
      {status}
    </span>
  );
};

export const SeverityBadge: React.FC<{ severity: string }> = ({ severity }) => {
  const styles: Record<string, string> = {
    High: 'bg-[#E46B6B]/15 text-[#b83e3e] border-[#E46B6B]/30',
    Critical: 'bg-[#E46B6B]/20 text-[#9b2c2c] border-[#E46B6B]/40',
    Medium: 'bg-[#F4A340]/15 text-[#b86d14] border-[#F4A340]/30',
    Low: 'bg-[#5AB7A5]/15 text-[#2d8070] border-[#5AB7A5]/30',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[severity] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {severity}
    </span>
  );
};

export const AlertStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const styles: Record<string, string> = {
    Draft: 'bg-slate-100 text-slate-700 border-slate-200',
    'Authority Review': 'bg-[#F4A340]/15 text-[#b86d14] border-[#F4A340]/30',
    Approved: 'bg-[#3978D5]/15 text-[#2658a6] border-[#3978D5]/30',
    Published: 'bg-[#4CAF88]/15 text-[#2d8562] border-[#4CAF88]/30',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {status}
    </span>
  );
};

export const TaskStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const styles: Record<string, string> = {
    Pending: 'bg-[#F4A340]/15 text-[#b86d14] border-[#F4A340]/30',
    Accepted: 'bg-[#3978D5]/15 text-[#2658a6] border-[#3978D5]/30',
    'In Progress': 'bg-[#5AB7A5]/15 text-[#2d8070] border-[#5AB7A5]/30',
    Completed: 'bg-[#4CAF88]/15 text-[#2d8562] border-[#4CAF88]/30',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {status}
    </span>
  );
};

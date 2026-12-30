import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { Lang, UI_COPY } from '../lib/i18n';

export interface AdminAddressValue {
  state_code: string;
  state_name: string;
  district_code: string;
  district_name: string;
  mandal_code: string;
  mandal_name: string;
  village_code: string;
  village_name: string;
  house_address: string;
}

export const EMPTY_ADDRESS: AdminAddressValue = {
  state_code: '36',
  state_name: 'Telangana',
  district_code: '',
  district_name: '',
  mandal_code: '',
  mandal_name: '',
  village_code: '',
  village_name: '',
  house_address: '',
};

interface LocOption {
  code: string;
  name: string;
  local_name?: string;
}

interface SearchSelectProps {
  label: string;
  placeholder: string;
  options: LocOption[];
  valueCode: string;
  valueName: string;
  disabled?: boolean;
  disabledHint?: string;
  loading?: boolean;
  required?: boolean;
  error?: string;
  allowAllLabel?: string;
  noMatchesLabel: string;
  clearLabel: string;
  showCode?: boolean;
  onChange: (opt: LocOption | null) => void;
}

const SearchableSelect: React.FC<SearchSelectProps> = ({
  label,
  placeholder,
  options,
  valueCode,
  valueName,
  disabled,
  disabledHint,
  loading,
  required,
  error,
  allowAllLabel,
  noMatchesLabel,
  clearLabel,
  showCode,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 120);
    return options
      .filter(
        (o) =>
          o.name.toLowerCase().includes(q) ||
          (o.local_name && o.local_name.toLowerCase().includes(q)) ||
          o.code.toLowerCase().includes(q)
      )
      .slice(0, 120);
  }, [options, query]);

  const handleOpen = () => {
    if (disabled) return;
    setOpen((prev) => !prev);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  return (
    <div ref={wrapRef} className="relative">
      <label className="block text-xs font-bold text-slate-700 mb-1">
        {label}
        {required && <span className="text-red-600 ml-0.5">*</span>}
      </label>

      <button
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left text-sm transition ${
          disabled
            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
            : error
            ? 'bg-white border-red-400 text-slate-900'
            : 'bg-white border-slate-300 text-slate-900 hover:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30'
        }`}
      >
        <span className={`truncate ${valueName ? 'font-medium text-slate-900' : 'text-slate-400'}`}>
          {loading
            ? 'Loading...'
            : valueName || (allowAllLabel ? allowAllLabel : disabled ? disabledHint || placeholder : placeholder)}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {valueCode && !disabled && allowAllLabel && (
            <span
              role="button"
              tabIndex={0}
              aria-label={clearLabel}
              onClick={(e) => {
                e.stopPropagation();
                onChange(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange(null);
                }
              }}
              className="p-0.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className={`w-4 h-4 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {error && (
        <div className="mt-1 text-[11px] font-semibold text-red-700 flex items-center gap-1">
          <AlertCircle className="w-3 h-3 shrink-0" /> {error}
        </div>
      )}

      {open && !disabled && (
        <div className="absolute z-40 mt-1.5 w-full bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
          <div className="p-2 border-b border-slate-100 flex items-center gap-2 bg-slate-50">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="w-full bg-transparent text-sm focus:outline-none text-slate-900"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-slate-400 hover:text-slate-700"
                aria-label={clearLabel}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <ul role="listbox" className="max-h-56 overflow-y-auto divide-y divide-slate-50 text-sm">
            {allowAllLabel && !query.trim() && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onChange(null);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full text-left px-3 py-2 hover:bg-blue-50 ${
                    !valueCode ? 'bg-blue-50 font-bold text-blue-800' : 'text-slate-600'
                  }`}
                >
                  {allowAllLabel}
                </button>
              </li>
            )}
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-slate-500">{noMatchesLabel}</li>
            ) : (
              filtered.map((opt) => (
                <li key={opt.code}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(opt);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full text-left px-3 py-2 hover:bg-blue-50 flex items-center justify-between gap-2 ${
                      opt.code === valueCode ? 'bg-blue-50 font-bold text-blue-800' : 'text-slate-800'
                    }`}
                  >
                    <span className="truncate">
                      {opt.name}
                      {opt.local_name && opt.local_name !== opt.name ? (
                        <span className="text-slate-500 text-xs ml-1.5">({opt.local_name})</span>
                      ) : null}
                    </span>
                    {showCode && (
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">Code {opt.code}</span>
                    )}
                  </button>
                </li>
              ))
            )}
          </ul>
          {options.length > 120 && !query.trim() && (
            <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500">
              Showing first 120 of {options.length}. Type to search all.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface AddressSelectorProps {
  value: AdminAddressValue;
  onChange: (next: AdminAddressValue) => void;
  lang?: Lang;
  mode?: 'form' | 'filter';
  showHouseAddress?: boolean;
  showCodes?: boolean;
  errors?: Partial<Record<'state' | 'district' | 'mandal' | 'village' | 'house_address', string>>;
  compact?: boolean;
}

export const AddressSelector: React.FC<AddressSelectorProps> = ({
  value,
  onChange,
  lang = 'English',
  mode = 'form',
  showHouseAddress = true,
  showCodes = false,
  errors = {},
  compact = false,
}) => {
  const t = UI_COPY[lang];
  const isFilter = mode === 'filter';

  const [states, setStates] = useState<LocOption[]>([]);
  const [districts, setDistricts] = useState<LocOption[]>([]);
  const [mandals, setMandals] = useState<LocOption[]>([]);
  const [villages, setVillages] = useState<LocOption[]>([]);
  const [villageDataAvailable, setVillageDataAvailable] = useState(true);
  const [villageNote, setVillageNote] = useState('');

  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingDistricts, setLoadingDistricts] = useState(false);
  const [loadingMandals, setLoadingMandals] = useState(false);
  const [loadingVillages, setLoadingVillages] = useState(false);

  // Load States once
  useEffect(() => {
    setLoadingStates(true);
    api
      .getStates()
      .then((res) => setStates(res.states || []))
      .catch(() => {})
      .finally(() => setLoadingStates(false));
  }, []);

  // Load Districts when State changes
  useEffect(() => {
    if (!value.state_code) {
      setDistricts([]);
      return;
    }
    setLoadingDistricts(true);
    api
      .getDistricts(value.state_code)
      .then((res) => setDistricts(res.districts || []))
      .catch(() => setDistricts([]))
      .finally(() => setLoadingDistricts(false));
  }, [value.state_code]);

  // Load Mandals when District changes
  useEffect(() => {
    if (!value.district_code) {
      setMandals([]);
      return;
    }
    setLoadingMandals(true);
    api
      .getMandals(value.district_code)
      .then((res) => setMandals(res.mandals || []))
      .catch(() => setMandals([]))
      .finally(() => setLoadingMandals(false));
  }, [value.district_code]);

  // Load Villages when Mandal changes
  useEffect(() => {
    if (!value.mandal_code) {
      setVillages([]);
      setVillageDataAvailable(true);
      setVillageNote('');
      return;
    }
    setLoadingVillages(true);
    api
      .getVillages(value.mandal_code)
      .then((res) => {
        setVillages(res.villages || []);
        setVillageDataAvailable(res.data_available !== false);
        setVillageNote(res.message || '');
      })
      .catch(() => {
        setVillages([]);
        setVillageDataAvailable(false);
      })
      .finally(() => setLoadingVillages(false));
  }, [value.mandal_code]);

  const gridClass = compact
    ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5'
    : 'grid grid-cols-1 sm:grid-cols-2 gap-3';

  return (
    <div className="space-y-3">
      <div className={gridClass}>
        <SearchableSelect
          label={t.stateLabel}
          placeholder={t.selectState}
          options={states}
          valueCode={value.state_code}
          valueName={value.state_name}
          loading={loadingStates}
          required={!isFilter}
          error={errors.state}
          allowAllLabel={isFilter ? 'All States' : undefined}
          noMatchesLabel={t.noMatches}
          clearLabel={t.clearBtn}
          showCode={showCodes}
          onChange={(opt) =>
            onChange({
              ...value,
              state_code: opt?.code || '',
              state_name: opt?.name || '',
              district_code: '',
              district_name: '',
              mandal_code: '',
              mandal_name: '',
              village_code: '',
              village_name: '',
            })
          }
        />

        <SearchableSelect
          label={t.districtLabel}
          placeholder={t.selectDistrict}
          options={districts}
          valueCode={value.district_code}
          valueName={value.district_name}
          disabled={!value.state_code}
          disabledHint={t.choosePrevious}
          loading={loadingDistricts}
          required={!isFilter}
          error={errors.district}
          allowAllLabel={isFilter ? 'All Districts' : undefined}
          noMatchesLabel={t.noMatches}
          clearLabel={t.clearBtn}
          showCode={showCodes}
          onChange={(opt) =>
            onChange({
              ...value,
              district_code: opt?.code || '',
              district_name: opt?.name || '',
              mandal_code: '',
              mandal_name: '',
              village_code: '',
              village_name: '',
            })
          }
        />

        <SearchableSelect
          label={t.mandalLabel}
          placeholder={t.selectMandal}
          options={mandals}
          valueCode={value.mandal_code}
          valueName={value.mandal_name}
          disabled={!value.district_code}
          disabledHint={t.choosePrevious}
          loading={loadingMandals}
          required={!isFilter}
          error={errors.mandal}
          allowAllLabel={isFilter ? 'All Mandals' : undefined}
          noMatchesLabel={t.noMatches}
          clearLabel={t.clearBtn}
          showCode={showCodes}
          onChange={(opt) =>
            onChange({
              ...value,
              mandal_code: opt?.code || '',
              mandal_name: opt?.name || '',
              village_code: '',
              village_name: '',
            })
          }
        />

        <SearchableSelect
          label={t.villageLabel}
          placeholder={t.selectVillage}
          options={villages}
          valueCode={value.village_code}
          valueName={value.village_name}
          disabled={!value.mandal_code || !villageDataAvailable}
          disabledHint={!value.mandal_code ? t.choosePrevious : t.noMatches}
          loading={loadingVillages}
          required={!isFilter && villageDataAvailable}
          error={errors.village}
          allowAllLabel={isFilter ? 'All Villages' : undefined}
          noMatchesLabel={t.noMatches}
          clearLabel={t.clearBtn}
          showCode={showCodes}
          onChange={(opt) =>
            onChange({
              ...value,
              village_code: opt?.code || '',
              village_name: opt?.name || '',
            })
          }
        />
      </div>

      {value.mandal_code && !villageDataAvailable && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {villageNote || t.villageDataPending}
        </div>
      )}

      {showHouseAddress && !isFilter && (
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            {t.houseAddressLabel}
            <span className="text-red-600 ml-0.5">*</span>
          </label>
          <input
            type="text"
            value={value.house_address}
            onChange={(e) => onChange({ ...value, house_address: e.target.value })}
            placeholder={t.houseAddressPlaceholder}
            className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 ${
              errors.house_address ? 'border-red-400' : 'border-slate-300'
            }`}
          />
          <p className="text-[11px] text-slate-500 mt-1">{t.houseAddressHelp}</p>
          {errors.house_address && (
            <div className="mt-1 text-[11px] font-semibold text-red-700 flex items-center gap-1">
              <AlertCircle className="w-3 h-3 shrink-0" /> {errors.house_address}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

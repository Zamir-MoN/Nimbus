'use client';

import React, { useMemo, useState } from 'react';
import { Search, ChevronDown } from 'lucide-react';

interface CountryOption {
  code: string;
  dial: string;
  name: string;
  flag: string;
  value: string;
}

const DIAL_CODES: Record<string, string> = {
  AF: '+93', AL: '+355', DZ: '+213', AD: '+376', AO: '+244', AG: '+1268', AR: '+54', AM: '+374',
  AU: '+61', AT: '+43', AZ: '+994', BS: '+1242', BH: '+973', BD: '+880', BB: '+1246', BY: '+375',
  BE: '+32', BZ: '+501', BJ: '+229', BT: '+975', BO: '+591', BA: '+387', BW: '+267', BR: '+55',
  BN: '+673', BG: '+359', BF: '+226', BI: '+257', CV: '+238', KH: '+855', CM: '+237', CA: '+1',
  CF: '+236', TD: '+235', CL: '+56', CN: '+86', CO: '+57', KM: '+269', CG: '+242', CD: '+243',
  CR: '+506', CI: '+225', HR: '+385', CU: '+53', CY: '+357', CZ: '+420', DK: '+45', DJ: '+253',
  DM: '+1767', DO: '+1809', EC: '+593', EG: '+20', SV: '+503', GQ: '+240', ER: '+291', EE: '+372',
  SZ: '+268', ET: '+251', FJ: '+679', FI: '+358', FR: '+33', GA: '+241', GM: '+220', GE: '+995',
  DE: '+49', GH: '+233', GR: '+30', GD: '+1473', GT: '+502', GN: '+224', GW: '+245', GY: '+592',
  HT: '+509', HN: '+504', HK: '+852', HU: '+36', IS: '+354', IN: '+91', ID: '+62', IR: '+98',
  IQ: '+964', IE: '+353', IL: '+972', IT: '+39', JM: '+1876', JP: '+81', JO: '+962', KZ: '+7',
  KE: '+254', KI: '+686', KP: '+850', KR: '+82', KW: '+965', KG: '+996', LA: '+856', LV: '+371',
  LB: '+961', LS: '+266', LR: '+231', LY: '+218', LI: '+423', LT: '+370', LU: '+352', MO: '+853',
  MG: '+261', MW: '+265', MY: '+60', MV: '+960', ML: '+223', MT: '+356', MH: '+692', MR: '+222',
  MU: '+230', MX: '+52', FM: '+691', MD: '+373', MC: '+377', MN: '+976', ME: '+382', MA: '+212',
  MZ: '+258', MM: '+95', NA: '+264', NR: '+674', NP: '+977', NL: '+31', NZ: '+64', NI: '+505',
  NE: '+227', NG: '+234', MK: '+389', NO: '+47', OM: '+968', PK: '+92', PW: '+680', PS: '+970',
  PA: '+507', PG: '+675', PY: '+595', PE: '+51', PH: '+63', PL: '+48', PT: '+351', QA: '+974',
  RO: '+40', RU: '+7', RW: '+250', KN: '+1869', LC: '+1758', VC: '+1784', WS: '+685', SM: '+378',
  ST: '+239', SA: '+966', SN: '+221', RS: '+381', SC: '+248', SL: '+232', SG: '+65', SK: '+421',
  SI: '+386', SB: '+677', SO: '+252', ZA: '+27', SS: '+211', ES: '+34', LK: '+94', SD: '+249',
  SR: '+597', SE: '+46', CH: '+41', SY: '+963', TW: '+886', TJ: '+992', TZ: '+255', TH: '+66',
  TL: '+670', TG: '+228', TO: '+676', TT: '+1868', TN: '+216', TR: '+90', TM: '+993', TV: '+688',
  UG: '+256', UA: '+380', AE: '+971', GB: '+44', US: '+1', UY: '+598', UZ: '+998', VU: '+678',
  VA: '+379', VE: '+58', VN: '+84', YE: '+967', ZM: '+260', ZW: '+263',
};

function codeToFlag(code: string): string {
  return String.fromCodePoint(
    ...code.toUpperCase().split('').map((c) => 127397 + c.charCodeAt(0)),
  );
}

function buildCountries(): CountryOption[] {
  const display =
    typeof Intl !== 'undefined' && Intl.DisplayNames
      ? new Intl.DisplayNames(['en'], { type: 'region' })
      : null;

  return Object.entries(DIAL_CODES)
    .map(([code, dial]) => {
      const name = display?.of(code) || code;
      const flag = codeToFlag(code);
      return {
        code,
        dial,
        name,
        flag,
        value: `${flag} ${name} (${dial})`,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function CountryLabelPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const countries = useMemo(() => buildCountries(), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return countries;
    const qDigits = q.replace(/^\+/, '');
    return countries.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.dial.includes(q) ||
        c.dial.slice(1).startsWith(qDigits),
    );
  }, [countries, query]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="nimbus-input w-full px-3 py-2 text-xs flex items-center justify-between gap-2 text-left"
      >
        <span className="truncate">{value || 'Select country...'}</span>
        <ChevronDown className="w-3.5 h-3.5 text-text-muted shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 nimbus-card bg-bg-secondary shadow-2xl z-30 overflow-hidden">
          <div className="p-2 border-b border-border-subtle">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search country or code (e.g. +91, 266, India)..."
                className="nimbus-input w-full pl-8 pr-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-border-subtle">
            {filtered.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  onChange(c.value);
                  setOpen(false);
                  setQuery('');
                }}
                className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 hover:bg-bg-elevated transition-colors ${
                  value === c.value ? 'bg-accent-primary/15 text-accent-primary' : 'text-text-primary'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <span className="text-base leading-none">{c.flag}</span>
                  <span className="truncate">{c.name}</span>
                </span>
                <span className="text-[11px] font-mono text-text-secondary shrink-0">
                  {c.dial} · {c.code}
                </span>
              </button>
            ))}

            {filtered.length === 0 && query.trim() && (
              <button
                type="button"
                onClick={() => {
                  onChange(query.trim());
                  setOpen(false);
                  setQuery('');
                }}
                className="w-full text-left px-3 py-2.5 text-xs text-accent-primary hover:bg-bg-elevated"
              >
                Use custom label: &ldquo;{query.trim()}&rdquo;
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

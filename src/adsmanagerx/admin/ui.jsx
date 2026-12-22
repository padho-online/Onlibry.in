import { useMemo } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { normalizeConfig } from '../config.js';
import { resolveSlotContext } from '../core/deviceResolver.js';
import { evaluateEligibility } from '../core/eligibilityEngine.js';
import { selectCandidates } from '../core/adSelector.js';
import {
  DEVICES,
  WEEKDAYS,
  emptyDevices,
  emptyFrequency,
  emptySchedule,
  inputCls
} from './constants.js';

export function Panel({ title, description, actions, children }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-base font-bold text-gray-900">{title}</h2>}
            {description && <p className="mt-1 text-xs text-gray-500">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({ children, icon: Icon, variant = 'primary', className = '', ...props }) {
  const styles = {
    primary: 'bg-green-600 text-white hover:bg-green-700',
    secondary: 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-green-700 hover:bg-green-50'
  };
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`}
      {...props}
    >
      {Icon && <Icon size={14} />}
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'gray' }) {
  const styles = {
    green: 'bg-green-100 text-green-800',
    red: 'bg-red-100 text-red-700',
    amber: 'bg-amber-100 text-amber-800',
    blue: 'bg-blue-100 text-blue-800',
    purple: 'bg-purple-100 text-purple-800',
    gray: 'bg-gray-100 text-gray-700'
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${styles[tone] || styles.gray}`}>{children}</span>;
}

export function Stat({ label, value, hint, tone = 'green' }) {
  const tones = {
    green: 'from-green-50 to-white text-green-700',
    blue: 'from-blue-50 to-white text-blue-700',
    purple: 'from-purple-50 to-white text-purple-700',
    amber: 'from-amber-50 to-white text-amber-700'
  };
  return (
    <div className={`rounded-xl border border-gray-200 bg-gradient-to-br p-3 ${tones[tone] || tones.green}`}>
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-extrabold text-gray-900">{value}</p>
      {hint && <p className="mt-0.5 text-[10px] text-gray-500">{hint}</p>}
    </div>
  );
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {message}
    </div>
  );
}

export function SuccessBox({ message }) {
  if (!message) return null;
  return (
    <div className="mb-3 flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs font-medium text-green-800">
      <Check size={15} className="mt-0.5 shrink-0" /> {message}
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-semibold text-gray-700">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-gray-500">{hint}</span>}
    </label>
  );
}

export function ScheduleFields({ schedule, onChange, disabled }) {
  const value = schedule || emptySchedule();
  const patch = (key, next) => onChange({ ...value, [key]: next });
  const toggleDay = day => {
    const days = Array.isArray(value.days) ? value.days : [];
    patch('days', days.includes(day) ? days.filter(item => item !== day) : [...days, day].sort((a, b) => a - b));
  };
  const hourValue = input => input.target.value === '' ? null : Number(input.target.value);
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Field label="Start date & time (UTC, optional)">
        <input className={inputCls} disabled={disabled} placeholder="2026-01-01T00:00:00Z"
          value={value.startAt || ''} onChange={event => patch('startAt', event.target.value.trim() || null)} />
      </Field>
      <Field label="End date & time (UTC, optional)">
        <input className={inputCls} disabled={disabled} placeholder="2026-12-31T23:59:59Z"
          value={value.endAt || ''} onChange={event => patch('endAt', event.target.value.trim() || null)} />
      </Field>
      <Field label="Daily start hour (0–23)">
        <input className={inputCls} disabled={disabled} type="number" min="0" max="23"
          value={value.startHour ?? ''} onChange={event => patch('startHour', hourValue(event))} />
      </Field>
      <Field label="Daily end hour (0–23)">
        <input className={inputCls} disabled={disabled} type="number" min="0" max="23"
          value={value.endHour ?? ''} onChange={event => patch('endHour', hourValue(event))} />
      </Field>
      <Field label="Timezone">
        <input className={inputCls} disabled={disabled} placeholder="Asia/Kolkata or UTC"
          value={value.timezone || 'UTC'} onChange={event => patch('timezone', event.target.value)} />
      </Field>
      <div className="flex flex-col gap-1 text-xs">
        <span className="font-semibold text-gray-700">Active weekdays (none = every day)</span>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((label, day) => (
            <label key={day} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px]">
              <input type="checkbox" disabled={disabled} checked={(value.days || []).includes(day)}
                onChange={() => toggleDay(day)} />
              {label}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export function FrequencyFields({ frequency, onChange, disabled }) {
  const value = frequency || emptyFrequency();
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {[
        ['maxPerPage', 'Max views per page (0 = unlimited)', 0, 20],
        ['minIntervalSeconds', 'Minimum seconds between ads', 0, 3600],
        ['cooldownMinutes', 'Cooldown after view (minutes)', 0, 10080]
      ].map(([key, label, min, max]) => (
        <Field key={key} label={label}>
          <input className={inputCls} disabled={disabled} type="number" min={min} max={max}
            value={value[key] ?? 0}
            onChange={event => onChange({ ...value, [key]: Math.max(min, Math.min(max, Number(event.target.value) || 0)) })} />
        </Field>
      ))}
    </div>
  );
}

export function DeviceChecks({ devices, onChange, disabled }) {
  const value = devices || emptyDevices();
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      {DEVICES.map(([key, label]) => (
        <label key={key} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 font-medium text-gray-700">
          <input type="checkbox" disabled={disabled} checked={value[key] !== false}
            onChange={event => onChange({ ...value, [key]: event.target.checked })} />
          {label}
        </label>
      ))}
    </div>
  );
}

export function PersonalCreativePreview({ creative, device = 'desktop', maxWidth }) {
  const imgSrc = device === 'mobile' && creative?.mobileImageUrl
    ? creative.mobileImageUrl
    : (creative?.imageUrl || creative?.mobileImageUrl || '');
  const isCard = creative?.creativeType === 'banner_card' || Boolean(creative?.headline || creative?.ctaText);

  if (!imgSrc && !isCard) {
    return (
      <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-xs text-gray-500">
        Add an image URL or headline/CTA to preview this creative.
      </div>
    );
  }

  if (!isCard && imgSrc) {
    return (
      <img
        src={imgSrc}
        alt={creative.alt || creative.name || 'Personal ad preview'}
        style={{
          display: 'block',
          maxWidth: maxWidth ? `${maxWidth}px` : '100%',
          width: creative.width > 0 ? `${creative.width}px` : '100%',
          height: 'auto',
          margin: '0 auto',
          borderRadius: `${creative.borderRadius ?? 8}px`
        }}
      />
    );
  }

  const variant = creative.layoutVariant || 'card';
  const bg = creative.gradientEnd
    ? `linear-gradient(${creative.gradientAngle ?? 135}deg, ${creative.bgColor || '#ffffff'}, ${creative.gradientEnd})`
    : (creative.bgColor || '#ffffff');

  return (
    <div
      style={{
        position: 'relative',
        display: variant === 'split' ? 'grid' : 'flex',
        gridTemplateColumns: variant === 'split' ? (imgSrc ? 'minmax(110px, 38%) 1fr' : '1fr') : undefined,
        flexDirection: variant === 'compact' ? 'row' : 'column',
        alignItems: variant === 'compact' || variant === 'split'
          ? 'center'
          : (creative.contentPosition === 'center' ? 'center' : creative.contentPosition === 'right' ? 'flex-end' : 'flex-start'),
        justifyContent: variant === 'compact' ? 'space-between' : 'center',
        gap: '12px',
        width: '100%',
        maxWidth: `${creative.width > 0 ? creative.width : (maxWidth || 728)}px`,
        margin: '0 auto',
        padding: variant === 'compact' ? '12px 16px' : '16px',
        borderRadius: `${creative.borderRadius ?? 12}px`,
        border: (creative.borderWidth ?? 1) > 0 ? `${creative.borderWidth ?? 1}px solid ${creative.borderColor || '#e5e7eb'}` : '0',
        background: bg,
        color: creative.textColor || '#111827',
        fontFamily: creative.fontFamily || 'inherit',
        textAlign: creative.textAlign || 'left',
        overflow: 'hidden'
      }}
    >
      {imgSrc && (
        <img
          src={imgSrc}
          alt={creative.alt || creative.headline || 'Preview'}
          style={{
            objectFit: creative.imageFit || 'cover',
            objectPosition: `${creative.focalX ?? 50}% ${creative.focalY ?? 50}%`,
            position: variant === 'overlay' ? 'absolute' : 'relative',
            inset: variant === 'overlay' ? 0 : undefined,
            width: variant === 'compact' ? '64px' : '100%',
            height: variant === 'overlay' ? '100%' : (variant === 'compact' ? '64px' : undefined),
            maxHeight: variant === 'overlay' || variant === 'compact' ? undefined : (variant === 'split' ? '180px' : '220px'),
            borderRadius: variant === 'overlay' ? 0 : `${Math.max(4, Math.min(12, creative.borderRadius ?? 12))}px`,
            zIndex: 0
          }}
        />
      )}
      {variant === 'overlay' && Number(creative.overlayOpacity) > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, Number(creative.overlayOpacity) / 100))})`,
            zIndex: 1
          }}
        />
      )}
      <div
        className="relative z-[2] flex min-w-0 flex-1 flex-col gap-1.5"
        style={{
          alignItems: creative.textAlign === 'center' ? 'center' : creative.textAlign === 'right' ? 'flex-end' : 'flex-start'
        }}
      >
        <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">Sponsored</span>
        {creative.headline && <div className="text-base font-bold leading-snug">{creative.headline}</div>}
        {creative.description && variant !== 'compact' && <div className="text-xs leading-relaxed opacity-90">{creative.description}</div>}
        {creative.ctaText && (
          <span
            className="mt-1 inline-block rounded-lg px-3.5 py-1.5 text-xs font-bold"
            style={{ background: creative.ctaBgColor || '#16a34a', color: creative.ctaTextColor || '#ffffff' }}
          >
            {creative.ctaText}
          </span>
        )}
      </div>
    </div>
  );
}

export function AdPreviewCard({ config, placement, width, height, title }) {
  const normalized = useMemo(() => normalizeConfig(config), [config]);
  const slot = useMemo(() => resolveSlotContext({
    width, height, pathname: '/preview', search: '', config: normalized
  }), [normalized, width, height]);
  const preview = useMemo(() => {
    const context = {
      loading: false,
      device: slot.device,
      orientation: slot.orientation,
      width,
      viewportWidth: width,
      viewportHeight: height,
      hostname: 'onlibry.in',
      pathname: '/preview'
    };
    const eligibility = evaluateEligibility(normalized, placement, context);
    if (!eligibility.eligible) return { eligibility, candidates: [] };
    const candidates = selectCandidates({
      rawConfig: normalized,
      placement,
      context,
      frequency: null
    });
    return { eligibility, candidates };
  }, [normalized, placement, slot, width, height]);
  const candidate = preview.candidates[0] || null;
  const profile = slot.device ? normalized.deviceProfiles?.[slot.device] : null;
  const status = preview.eligibility.eligible
    ? (candidate ? `Selected: ${candidate.provider}${candidate.unitId ? ` / ${candidate.unitId}` : ''}` : 'Collapsed — no compatible provider/unit')
    : `Collapsed — ${preview.eligibility.reasons.join(', ')}`;
  let domainWarning = '';
  if (candidate?.provider === 'adsterra' && normalized.previewMode !== true) {
    const domain = String(normalized.providers?.adsterra?.domain || '').toLowerCase().replace(/^www\./, '');
    if (!domain || domain !== 'onlibry.in') domainWarning = 'Adsterra domain gate would reject on production onlibry.in.';
  }
  return (
    <div className="min-w-0 space-y-2 rounded-xl border border-gray-200 bg-white p-3" data-preview-placement={placement} data-preview-device={slot.device || 'unmatched'}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="text-xs font-bold text-gray-900">{title || `${width}×${height}`}</strong>
        <span className="text-[11px] text-gray-500">
          {slot.device || 'No matching profile'} · {slot.orientation} · {width}×{height}
          {profile && profile.enabled === false ? ' · profile disabled' : ''}
        </span>
      </div>
      {!candidate ? (
        <p role="status" className="text-xs text-gray-600">{status}</p>
      ) : (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-green-700">{status}</p>
          {domainWarning && <p className="text-xs text-amber-700">{domainWarning}</p>}
          <div className="max-w-full overflow-auto rounded-lg border border-dashed border-gray-300 bg-gray-50 p-2">
            {candidate.provider === 'adsterra' && candidate.unit?.kind === 'iframe' && (
              <div
                className="mx-auto flex items-center justify-center rounded bg-white text-center text-xs text-slate-600 shadow-xs"
                style={{ width: candidate.unit.width, height: candidate.unit.height, maxWidth: '100%' }}
              >
                <span>Adsterra iframe<br />{candidate.unit.width}×{candidate.unit.height}<br />{candidate.unit.key}</span>
              </div>
            )}
            {candidate.provider === 'adsterra' && candidate.unit?.kind === 'native' && (
              <div className="rounded bg-white p-2 text-center text-xs text-slate-600">
                Adsterra native container · {candidate.unit.containerId}
              </div>
            )}
            {candidate.provider === 'personal' && (
              <PersonalCreativePreview creative={candidate.creative} device={slot.device || 'desktop'} maxWidth={width} />
            )}
            {candidate.provider === 'google' && (
              <div className="mx-auto flex h-[250px] w-[300px] max-w-full items-center justify-center bg-white text-center text-xs text-slate-600">
                Google GPT · {candidate.placement}
              </div>
            )}
          </div>
          <p className="text-[11px] text-gray-400">Preview only — third-party scripts are not executed here.</p>
        </div>
      )}
    </div>
  );
}

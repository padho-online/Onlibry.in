import { useEffect, useState } from 'react';
import { FONTS, inlineLinkId, safeUrl } from './model';
import { useReducedMotion } from './useReducedMotion';
import './banner.css';

const assetPath = id => '/api/homesliderx?action=asset&id=' + encodeURIComponent(id);
const shadows = { none: 'none', soft: '0 .16em .4em #0005', strong: '0 .3em .8em #0008', glow: '0 0 .65em currentColor' };
const masks = {
  circle: 'circle(50%)', ellipse: 'ellipse(50% 44%)', diamond: 'polygon(50% 0,100% 50%,50% 100%,0 50%)',
  hexagon: 'polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)'
};
const patterns = {
  dots: 'radial-gradient(currentColor 1px, transparent 1px)',
  lines: 'repeating-linear-gradient(135deg, transparent 0 9px, currentColor 9px 10px)',
  checks: 'conic-gradient(currentColor 25%, transparent 0 50%, currentColor 0 75%, transparent 0)'
};

function fillOf(item, defaultFill = 'transparent') {
  const { gradient, gradientAngle, gradientEnd, fill } = item;
  const start = fill || defaultFill;
  if (gradient === 'linear') return 'linear-gradient(' + gradientAngle + 'deg,' + start + ',' + gradientEnd + ')';
  if (gradient === 'radial') return 'radial-gradient(' + start + ',' + gradientEnd + ')';
  if (gradient === 'conic') return 'conic-gradient(from ' + gradientAngle + 'deg,' + start + ',' + gradientEnd + ')';
  return start;
}

function assetSource(item, sources, editor) {
  return item.asset ? sources?.[item.asset] || (editor ? '' : assetPath(item.asset)) : safeUrl(item.src, true);
}

function sized(value, layout) { return (value * 100 / layout.width) + 'cqw'; }
function filter(item) {
  return 'blur(' + item.blur + 'px) brightness(' + item.brightness + '%) contrast(' + item.contrast + '%) saturate(' + item.saturation + '%)';
}

function getVariables(text, variables = {}, fallbacks = {}) {
  return String(text ?? '').replace(/\{\{([a-zA-Z]+\.[a-zA-Z]+)\}\}/g, (source, key) =>
    variables[key] ?? fallbacks[key] ?? source);
}
function remaining(target, now) {
  const seconds = Math.max(0, Math.floor((Date.parse(target) - now) / 1000) || 0);
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  return (days ? days + 'd ' : '') + clock;
}
function useCountdown(target) {
  const [time, setTime] = useState(() => Date.now());
  useEffect(() => {
    if (!target || Date.parse(target) <= Date.now()) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTime(now);
      if (Date.parse(target) <= now) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [target]);
  return target ? remaining(target, time) : '';
}
function Countdown({ target }) {
  const time = useCountdown(target);
  return <time dateTime={target || undefined} aria-label="Time remaining">{time || 'Set countdown date'}</time>;
}

function linkAttributes(href, newTab) {
  return { href, target: newTab ? '_blank' : undefined, rel: newTab ? 'noopener noreferrer' : undefined };
}
function mediaStyle(element) {
  return { objectFit: element.fit, objectPosition: element.focalX + '% ' + element.focalY + '%',
    filter: filter(element), clipPath: masks[element.mask], transform: 'scale(' + (element.flipX ? -1 : 1) + ',' + (element.flipY ? -1 : 1) + ')' };
}

function Element({ element: item, layout, sources, editor, eager, reduced, text, click }) {
  if (item.hidden) return null;
  const x = sized(item.x + layout.padding, layout);
  const y = sized(item.y + layout.padding, layout);
  const href = editor ? '' : safeUrl(item.href);
  const isButton = item.type === 'button';
  const isImage = ['image', 'svg', 'qr'].includes(item.type);
  const isVideo = item.type === 'video';
  const isHeading = item.type === 'heading';
  const source = assetSource(item, sources, editor);
  const position = {
    left: x, top: y, width: isButton && item.widthMode === 'full' ? 'calc(100% - ' + x + ' - ' + sized(layout.padding, layout) + ')' : isButton && item.widthMode === 'auto' ? 'max-content' : sized(item.w, layout),
    maxWidth: isButton ? 'calc(100% - ' + x + ')' : undefined, height: sized(item.h, layout), transform: 'rotate(' + item.rotation + 'deg)',
    opacity: item.opacity
  };
  const visual = {
    '--hs-normal-fill': item.type === 'pattern' ? patterns[item.pattern] : isButton && ['outline', 'ghost'].includes(item.variant) ? 'transparent' :
      isButton && item.variant === 'gradient' && item.gradient === 'none' ? 'linear-gradient(135deg,' + (item.fill || '#064e3b') + ',' + item.gradientEnd + ')' : fillOf(item),
    backgroundSize: item.type === 'pattern' ? '20px 20px' : undefined,
    '--hs-normal-color': item.color, fontFamily: FONTS[item.font], fontSize: sized(item.fontSize, layout),
    fontWeight: item.weight, fontStyle: item.italic ? 'italic' : 'normal',
    textDecoration: [item.underline && 'underline', item.strike && 'line-through'].filter(Boolean).join(' '),
    textAlign: item.align, lineHeight: item.lineHeight, letterSpacing: sized(item.letterSpacing, layout),
    wordSpacing: sized(item.wordSpacing, layout), textTransform: item.transform, textWrap: item.wrap === 'balance' ? 'balance' : undefined,
    whiteSpace: item.wrap === 'nowrap' ? 'nowrap' : 'pre-wrap', textOverflow: item.overflow === 'ellipsis' ? 'ellipsis' : undefined,
    overflow: isImage || isVideo || item.overflow !== 'visible' ? 'hidden' : 'visible',
    overflowWrap: 'anywhere', textShadow: shadows[item.textShadow], WebkitTextStroke: item.outline ? sized(item.outline, layout) + ' ' + item.outlineColor : undefined,
    borderRadius: item.type === 'shape' && item.shape === 'ellipse' ? '50%' : sized(item.radius, layout),
    clipPath: item.type === 'shape' ? masks[item.shape] || (item.shape === 'triangle' ? 'polygon(50% 0,100% 100%,0 100%)' : undefined) : undefined,
    border: isButton && item.variant === 'ghost' ? 'none' : sized(item.variant === 'outline' ? Math.max(1, item.border) : item.border, layout) + ' ' + item.borderStyle + ' ' + item.borderColor,
    boxShadow: shadows[item.shadow], padding: sized(item.padding, layout),
    alignContent: item.vertical === 'center' ? 'center' : item.vertical,
    '--hs-hover-color': item.hoverColor || undefined, '--hs-hover-fill': item.hoverFill || undefined,
    '--hs-focus-color': item.focusColor || undefined, '--hs-focus-fill': item.focusFill || undefined,
    '--hs-active-color': item.activeColor || undefined, '--hs-active-fill': item.activeFill || undefined,
    animationDuration: item.duration + 'ms', animationDelay: item.delay + 'ms', animationTimingFunction: item.easing
  };
  const icon = item.icon && <span aria-hidden="true">{item.icon}</span>;
  const label = text(item.text);
  let content = label;
  if (item.type === 'countdown') content = <Countdown key={item.target} target={item.target} />;
  if (item.type === 'icon') content = <span aria-hidden={!item.label} aria-label={item.label || undefined}>{item.icon || label}</span>;
  if (['shape', 'pattern', 'divider', 'container'].includes(item.type)) content = null;
  if (isImage) content = source ? <img src={source} alt={item.alt} style={mediaStyle(item)}
    loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding="async" draggable={false} /> : null;
  if (isVideo) content = source ? <video src={source} aria-label={item.alt} style={mediaStyle(item)}
    controls={!editor} playsInline preload={eager ? 'metadata' : 'none'} /> : null;
  if (item.type === 'rich' && item.runs?.length) content = item.runs.map((run, index) => {
    const target = !href && !editor && safeUrl(run.href);
    const Tag = target ? 'a' : 'span';
    return <Tag key={index} {...(target ? linkAttributes(target, run.newTab) : {})} onClick={target ? () => click?.(inlineLinkId(item.id, index)) : undefined}
      style={{ fontWeight: run.bold ? 800 : undefined, fontStyle: run.italic ? 'italic' : undefined,
        textDecoration: [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean).join(' ') || undefined,
        color: run.color || undefined }}>{text(run.text)}</Tag>;
  });
  if (isButton) content = <span className="hs-button-label">{item.iconPosition === 'before' && icon}{label}{item.iconPosition === 'after' && icon}</span>;
  if (item.textGradient && !isImage && !isVideo) content = <span className="hs-gradient-text"
    style={{ backgroundImage: 'linear-gradient(90deg,' + item.color + ',' + item.textGradient + ')' }}>{content}</span>;
  const Tag = href && !isVideo ? 'a' : isHeading ? 'h2' : item.type === 'paragraph' ? 'p' : 'div';
  const animated = !editor && !reduced && item.animation !== 'none';
  return <div className="hs-element" style={position} data-hs-element={item.id}>
    <Tag className={'hs-element-content' + (animated ? ' hs-motion-' + item.animation : '')}
      data-interaction={item.interaction} data-button={isButton || undefined} style={visual}
      {...(Tag === 'a' ? { ...linkAttributes(href, item.newTab), 'aria-label': item.label || undefined, onClick: () => click?.(item.id) } : {})}>
      {content}
    </Tag>
  </div>;
}

export function Banner({ banner, layout, sources, editor = false, eager = false, variables, onClick, height, frame }) {
  const reduced = useReducedMotion();
  const href = editor ? '' : safeUrl(banner.slide.href);
  const usesCountdown = layout.elements.some(element => [element.text, ...(element.runs || []).map(run => run.text)]
    .some(value => value?.includes('{{countdown.remaining}}')));
  const countdown = useCountdown(usesCountdown ? banner.schedule.end : '');
  const text = value => getVariables(value, countdown ? { ...variables, 'countdown.remaining': countdown } : variables, banner.fallbacks);
  const artRatio = layout.width / layout.height;
  const ratio = frame?.fixed ? artRatio : frame?.ratio || artRatio;
  return <div className="hs-banner" aria-label={banner.title} data-frame={frame ? (frame.fixed ? 'fixed' : 'ratio') : undefined}
    style={{ aspectRatio: frame ? ratio : layout.width + ' / ' + layout.height,
      height: height ?? (frame?.fixed ? frame.height : undefined),
      minHeight: frame?.fixed ? undefined : frame?.minHeight || undefined,
      maxHeight: frame?.fixed ? frame.height : frame?.maxHeight || undefined,
      '--hs-art-ratio': artRatio, '--hs-frame-ratio': ratio }}>
    {layout.backgrounds.map((layer, index) => {
      const source = assetSource(layer, sources, editor);
      const gradient = ['linear', 'radial', 'conic'].includes(layer.gradient);
      const pattern = layer.kind === 'pattern';
      return <div className="hs-background" key={index} aria-hidden="true" style={{ opacity: layer.opacity,
        backgroundColor: !pattern && !gradient ? fillOf(layer) : undefined,
        backgroundImage: pattern ? patterns[layer.pattern] : gradient ? fillOf(layer) : undefined,
        backgroundSize: '20px 20px', color: layer.fill }}>
        {layer.kind === 'image' && source && <img src={source} alt="" style={{ ...mediaStyle(layer),
          objectFit: 'var(--hs-image-fit, ' + layer.fit + ')' }}
          loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding="async" draggable={false} />}
        {layer.kind === 'video' && source && !reduced && <video src={source} style={{ ...mediaStyle(layer),
          objectFit: 'var(--hs-image-fit, ' + layer.fit + ')' }} tabIndex={-1}
          muted autoPlay loop playsInline preload={eager ? 'metadata' : 'none'} />}
      </div>;
    })}
    {href && <a className="hs-banner-link" {...linkAttributes(href, banner.slide.newTab)}
      aria-label={banner.slide.label || banner.title} onClick={() => onClick?.('banner')} />}
    <div className="hs-artboard">
      {layout.elements.map(element => <Element key={element.id} element={element} layout={layout} sources={sources}
        editor={editor} eager={eager} reduced={reduced} text={text} click={onClick} />)}
    </div>
  </div>;
}

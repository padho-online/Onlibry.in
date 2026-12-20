import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getSliderCardsFromD1 } from '../services/d1Service';
import { getBannerTemplate, FALLBACK_BANNER_GRADIENT } from '../utils/bannerTemplates';
import { Banner } from '../homesliderx/Banner';
import SliderNav from '../homesliderx/SliderNav';
import { useReducedMotion } from '../homesliderx/useReducedMotion';
import { DEVICES, deviceAt, layoutAt, safeUrl, validateSettings } from '../homesliderx/model';
import { MOBILE_PRESETS, mobileGeometry } from '../homesliderx/mobile';
import { deviceVisible, frameFor, navVisibility, sliderStyle } from '../homesliderx/frame';
import { homeSlider, variableKeys } from '../homesliderx/client';
import { trackBanner } from '../homesliderx/tracking';

const initialSettings = validateSettings({});
const emptyPublic = { slides: [], replaced: [], settings: initialSettings };
const noVariables = {};
const mobileAspectRatio = MOBILE_PRESETS.standard.width + ' / ' + MOBILE_PRESETS.standard.height;

function shuffleRank(id, seed) {
  let rank = seed;
  for (const char of id) rank = Math.imul(rank ^ char.charCodeAt(0), 16777619);
  return rank >>> 0;
}

function LegacyBanner({ slide, eager }) {
  const template = getBannerTemplate(slide.image_url);
  const image = !template && safeUrl(slide.image_url, true);
  const href = safeUrl(slide.link);
  const external = /^https?:/.test(href);
  return <div className={'hs-slider-legacy ' + (template?.gradient || FALLBACK_BANNER_GRADIENT)}>
    {image && <img src={image} alt="" loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'}
      onError={event => { event.currentTarget.hidden = true; }} />}
    <span aria-hidden="true" className="!absolute inset-0 bg-gradient-to-r from-black/55 via-black/25 to-black/10" />
    {href && <a className="hs-banner-link" href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}
      aria-label={slide.button_text ? slide.title + ' — ' + slide.button_text : slide.title} />}
    <h2 className="text-xl md:text-2xl font-bold mb-2 line-clamp-2">{slide.title}</h2>
    <p className="text-sm md:text-base text-white/90 line-clamp-3">{slide.description}</p>
    {slide.button_text && <span className="hs-legacy-cta">{slide.button_text} →</span>}
  </div>;
}

function VisibleBanner({ slide, device, children, active }) {
  const root = useRef(null);
  const { id, version } = slide;
  useEffect(() => {
    if (!active || !version || !root.current) return;
    let timer;
    let visible = false;
    let recorded = false;
    const check = () => {
      clearTimeout(timer);
      if (!visible || document.hidden || recorded) return;
      timer = setTimeout(() => {
        recorded = true;
        trackBanner({ id, version }, device);
      }, 1000);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .5;
      check();
    }, { threshold: [.5] });
    observer.observe(root.current);
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); observer.disconnect(); document.removeEventListener('visibilitychange', check); };
  }, [id, version, device, active]);
  return <div ref={root} className="min-w-0">{children}</div>;
}

export default function NotificationSlider() {
  const { user, loading: authLoading } = useAuth();
  const [legacy, setLegacy] = useState(null);
  const [delivery, setDelivery] = useState(null);
  const [audienceDelivery, setAudienceDelivery] = useState(null);
  const [variables, setVariables] = useState(noVariables);
  const [width, setWidth] = useState(() => window.innerWidth);
  const [cursor, setCursor] = useState({ id: '', previous: '', direction: 1, serial: 0 });
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const reducedMotion = useReducedMotion();
  const touch = useRef(null);
  const suppressClick = useRef(false);
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 31));
  const guest = delivery || emptyPublic;

  useEffect(() => {
    let live = true;
    getSliderCardsFromD1().then(cards => { if (live) setLegacy(cards); }).catch(() => { if (live) setLegacy([]); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    const visibility = () => setHidden(document.hidden);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    async function refresh() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const data = await homeSlider('public', { signal: controller.signal });
        if (controller.signal.aborted) return;
        setDelivery(data);
        if (data.hasRestricted && user) {
          const personalized = await homeSlider('audience', { user, signal: controller.signal });
          if (!controller.signal.aborted) setAudienceDelivery({ uid: user.uid, data: personalized });
        } else {
          setAudienceDelivery(null);
        }
      } catch {
        if (!controller.signal.aborted) {
          setDelivery(current => current ? { ...current, slides: [] } : emptyPublic);
          setAudienceDelivery(null);
        }
      } finally { inFlight = false; }
    }
    refresh();
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [user]);

  const guestFallback = useMemo(() => authLoading || user
    ? { ...guest, slides: guest.slides.filter(item => item.banner.schedule.audience === 'all') } : guest, [authLoading, user, guest]);
  const currentData = user && audienceDelivery?.uid === user.uid ? audienceDelivery.data : guestFallback;
  const config = currentData.settings;
  const calm = reducedMotion && config.respectMotion !== false;
  const list = useMemo(() => {
    const replaced = new Set(currentData.replaced.map(String));
    const merged = [
      ...currentData.slides.filter(slide => !slide.banner.schedule.devices.length ||
        slide.banner.schedule.devices.includes(deviceAt(width, slide.banner.layouts.custom?.minViewport))),
      ...(legacy || []).filter(slide => !replaced.has(String(slide.id))).map(slide => ({ ...slide, id: 'legacy-' + slide.id, position: Number(slide.order) || 0 }))
    ];
    if (config.order === 'random') {
      return merged.sort((a, b) => shuffleRank(a.id, seed) - shuffleRank(b.id, seed));
    }
    return merged.sort((a, b) => (config.order === 'priority' ? (b.banner?.schedule.priority || 0) - (a.banner?.schedule.priority || 0) : 0)
      || a.position - b.position || String(a.id).localeCompare(String(b.id)));
  }, [currentData, legacy, width, config.order, seed]);
  const keys = variableKeys(list.filter(slide => slide.banner).map(slide => slide.banner));
  useEffect(() => {
    if (!keys) return;
    const controller = new AbortController();
    homeSlider('variables', { params: { keys }, signal: controller.signal }).then(result => setVariables(result.values)).catch(() => {});
    return () => controller.abort();
  }, [keys]);

  const displayDevice = deviceAt(width, Math.min(Infinity, ...list.map(slide => slide.banner?.layouts.custom?.minViewport ?? Infinity)));
  const columns = Math.min(list.length || 1, config[displayDevice] || 1);
  const mobile = width < DEVICES.tablet[2];
  const layouts = useMemo(() => new Map(list.map(slide => [slide.id, slide.banner
    ? layoutAt(slide.banner, deviceAt(width, slide.banner.layouts.custom?.minViewport))
    : MOBILE_PRESETS.standard])), [list, width]);
  const range = Math.max(1, config.loop ? list.length : list.length - columns + 1);
  const found = list.findIndex(slide => slide.id === cursor.id);
  const index = Math.max(0, Math.min(range - 1, found));
  const current = list[index];
  const duration = Math.max(1000, current?.banner?.slide.duration || config.duration);
  const transition = current?.banner?.slide.transition;
  const transitionType = transition && transition !== 'inherit' ? transition : config.transition;
  const transitionTime = current?.banner?.slide.transitionDuration || config.transitionDuration;
  const multiple = list.length > columns;
  const playing = multiple && config.autoplay && !calm && !hidden && !paused && !(hovering && config.pauseHover)
    && !(touching && config.pauseTouch) && !(focused && config.pauseInteraction) && (config.loop || index < range - 1);
  const currentId = current?.id;
  const nextId = list[(index + 1) % range]?.id;
  const go = (target, direction = 1, interaction = true) => {
    const entry = list[config.loop ? (target + range) % range : Math.max(0, Math.min(range - 1, target))];
    if (interaction && config.pauseInteraction) setPaused(true);
    if (!entry || entry === current) return;
    setCursor(old => ({ id: entry.id, previous: current?.id, direction, serial: old.serial + 1 }));
  };

  useEffect(() => {
    if (!playing || !nextId || currentId === nextId) return;
    const timer = setTimeout(() => {
      setCursor(old => ({ id: nextId, previous: currentId, direction: 1, serial: old.serial + 1 }));
    }, duration);
    return () => clearTimeout(timer);
  }, [playing, currentId, nextId, duration]);

  useEffect(() => {
    if (!cursor.previous) return;
    const timer = setTimeout(() => setCursor(old => ({ ...old, previous: '' })), transitionTime);
    return () => clearTimeout(timer);
  }, [cursor.serial, cursor.previous, transitionTime]);

  if ((legacy === null && delivery === null) || (mobile && (legacy === null || delivery === null))) {
    return mobile ? <div aria-hidden="true" className="hs-mobile-loading"><div style={{ aspectRatio: mobileAspectRatio }} /><span /></div>
      : <div aria-hidden="true" className="h-48 md:h-56 rounded-xl bg-gray-100 mb-6" />;
  }
  if (!list.length || !deviceVisible(config, displayDevice)) return null;

  const column = 'calc((100cqw - ' + config.gap * (columns - 1) + 'px) / ' + columns + ')';
  const geometries = mobile ? new Map(list.map(slide => [
    slide.id, mobileGeometry(layouts.get(slide.id), config, slide.banner?.slide, column)
  ])) : null;
  const heights = [...new Set(geometries ? [...geometries.values()].map(geometry => geometry.height) : [])];
  const mobileHeight = heights.length === 1 ? heights[0] : 'max(' + heights.join(',') + ')';
  const animate = !calm && transitionType !== 'none';
  const frameOf = slide => mobile ? null : frameFor(config, deviceAt(width, slide.banner?.layouts.custom?.minViewport));
  const frame = (start, leaving = false) => {
    const slides = list.slice(start, start + columns);
    if (config.loop && slides.length < columns) slides.push(...list.slice(0, columns - slides.length));
    return <div className={'hs-slider-frame ' + (!leaving && cursor.previous && animate ? 'hs-motion-' + (transitionType === 'crossfade' ? 'fade' : transitionType) : '')}
      key={(leaving ? 'previous-' : 'current-') + start + '-' + cursor.serial} data-leaving={leaving || undefined} aria-hidden={leaving || undefined}
      inert={leaving || undefined} style={{ animationDuration: transitionTime + 'ms', '--hs-slide-from': cursor.direction * 8 + '%' }}>
      {slides.map((slide, offset) => {
        const eager = !leaving && offset === 0 && cursor.serial === 0;
        const viewportDevice = deviceAt(width, slide.banner?.layouts.custom?.minViewport);
        const content = slide.banner ? <VisibleBanner key={slide.id + slide.version} slide={slide} active={!leaving} device={viewportDevice}>
          <Banner banner={slide.banner} layout={layouts.get(slide.id)} eager={eager} variables={variables}
            frame={frameOf(slide)} onClick={link => trackBanner(slide, viewportDevice, link)} />
        </VisibleBanner> : <LegacyBanner key={slide.id} slide={slide} eager={eager} />;
        return mobile ? <div className="hs-mobile-slot" key={slide.id}>
          <div className="hs-mobile-art" style={{ maxWidth: geometries.get(slide.id).maxWidth }}>{content}</div>
        </div> : content;
      })}
    </div>;
  };
  const previous = list.findIndex(slide => slide.id === cursor.previous);
  const position = mobile ? (config.mobileNavPosition === 'inside' ? 'inside' : 'outside') : config.navPosition;
  const nav = navVisibility(config, displayDevice);
  const showPause = config.autoplay && !calm;
  const navigation = multiple && (nav.arrows || nav.dots || showPause) &&
    <SliderNav config={config} position={position} arrows={nav.arrows} dots={nav.dots} list={list} range={range}
      index={index} paused={paused} calm={calm} onGo={go} onTogglePause={multiple ? () => setPaused(value => !value) : undefined} />;
  const style = { ...sliderStyle(config, { device: displayDevice, columns, mobile }),
    ...(mobile ? { '--hs-mobile-stage-height': mobileHeight, '--hs-mobile-ratio': mobileAspectRatio } : {}) };
  return <section className="hs-slider" data-mobile={mobile || undefined} data-motion={calm ? 'respect' : 'force'}
    data-height={config.heightMode} data-overflow={config.overflow} aria-label="Homepage banners" aria-roledescription="carousel"
    onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}
    onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    onKeyDown={config.keyboard === false ? undefined : event => {
      if (event.target.closest('video')) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const direction = event.key === 'ArrowLeft' ? -1 : 1;
        go(index + direction, direction);
      }
    }}
    style={style}>
    {position === 'outside-top' && navigation}
    <div className="hs-slider-window" data-inside={position === 'inside' && Boolean(navigation) || undefined}>
    <div className="hs-slider-stage" style={{ borderRadius: config.radius }}
      onTouchStart={event => { touch.current = event.touches[0]?.clientX; suppressClick.current = false; setTouching(true); }}
      onTouchEnd={event => {
        setTouching(false);
        const delta = event.changedTouches[0]?.clientX - touch.current;
        if (config.swipe && Math.abs(delta) > 45) { const dir = delta > 0 ? -1 : 1; suppressClick.current = true; go(index + dir, dir); }
      }} onTouchCancel={() => setTouching(false)}
      onClickCapture={event => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }}>
      {previous !== -1 && transitionType === 'crossfade' && animate && frame(previous, true)}
      {frame(index)}
      {playing && config.progress && <div key={cursor.serial} className="hs-progress" aria-hidden="true" style={{ animationDuration: duration + 'ms' }} />}
    </div>
      {position === 'inside' && navigation}
    </div>
    {position !== 'inside' && position !== 'outside-top' && navigation}
  </section>;
}

// Shared navigation controls for the public carousel and Slider Settings preview.
export default function SliderNav({ config, position, arrows, dots, list, range, index, paused, calm, onGo, onTogglePause }) {
  return <div className="hs-slider-nav" data-position={position}>
    {arrows && <button type="button" aria-label="Previous banner" disabled={!config.loop && index === 0} onClick={() => onGo(index - 1, -1)}>‹</button>}
    {dots && <div className="hs-slider-dots" aria-label="Choose a banner">{list.slice(0, range).map((slide, i) =>
      <button type="button" key={slide.id} aria-label={'Show banner ' + (i + 1)} aria-current={i === index ? 'true' : undefined}
        onClick={() => onGo(i, i < index ? -1 : 1)}>{i === index ? '●' : '○'}</button>)}</div>}
    {arrows && <button type="button" aria-label="Next banner" disabled={!config.loop && index === range - 1} onClick={() => onGo(index + 1)}>›</button>}
    {config.autoplay && !calm && onTogglePause && <button type="button" aria-label={paused ? 'Resume banners' : 'Pause banners'}
      onClick={onTogglePause}>{paused ? '▶' : 'Ⅱ'}</button>}
  </div>;
}

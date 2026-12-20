// Shared navigation controls for the public carousel and Slider Settings preview.
export default function SliderNav({ config, position, arrows, dots, list, range, index, paused, calm, onGo, onTogglePause }) {
  return <div className="hs-slider-nav" data-position={position}>
    <div className="hs-slider-nav-controls">
      {arrows && <button className="hs-slider-arrow" data-direction="previous" type="button" aria-label="Previous banner"
        disabled={!config.loop && index === 0} onClick={() => onGo(index - 1, -1)} />}
      {dots && <div className="hs-slider-dots" role="group" aria-label="Choose a banner">{list.slice(0, range).map((slide, i) =>
        <button className="hs-slider-dot" type="button" key={slide.id} aria-label={'Show banner ' + (i + 1)}
          aria-current={i === index ? 'true' : undefined} onClick={() => onGo(i, i < index ? -1 : 1)} />)}</div>}
      {arrows && <button className="hs-slider-arrow" data-direction="next" type="button" aria-label="Next banner"
        disabled={!config.loop && index === range - 1} onClick={() => onGo(index + 1)} />}
      {config.autoplay && !calm && onTogglePause && <button className="hs-slider-playback" type="button"
        aria-label={paused ? 'Resume banners' : 'Pause banners'} onClick={onTogglePause}>{paused ? 'Resume' : 'Pause'}</button>}
    </div>
  </div>;
}

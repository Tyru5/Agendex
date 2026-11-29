import mark from '../assets/agendex-mark.png';

/** The index mark alone, painted in the current accent. */
export function AgendexMark() {
  return (
    <span
      className="agendex-logo-symbol"
      style={{ maskImage: `url(${mark})` }}
      aria-hidden="true"
    />
  );
}

/** The Painter-designed index mark with a live, theme-aware wordmark. */
export function AgendexLogo() {
  return (
    <span className="agendex-logo">
      <AgendexMark />
      <span>Agendex</span>
    </span>
  );
}

import AdSlot from './AdSlot.jsx';

// Backward-compatible wrapper. Every legacy integration now goes through the
// V2 provider/fallback lifecycle, but keeps its original `config`/`access` API.
export default function DisplayAd(props) {
  return <AdSlot {...props} />;
}

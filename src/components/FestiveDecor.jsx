import { useSettings } from '../context/SettingsContext';
import { festiveDecorEnabled } from '../utils/christmasSeason';

const FLAKES = Array.from({ length: 56 }, (_, i) => {
  const star = i % 5 === 0;
  return {
    star,
    left: (i * 37.7) % 100,
    size: star ? 12 + (i % 4) * 3 : 3 + ((i * 7) % 5),
    duration: 10 + ((i * 5) % 12),
    delay: -((i * 3.3) % 22)
  };
});

// Decorated tree: three snow-edged tiers, baubles, garland, star.
const TIERS = [
  { y: 40, w: 46, h: 72 },
  { y: 84, w: 70, h: 84 },
  { y: 136, w: 94, h: 96 }
];
const BAUBLES = [
  [100, 74, 'r'], [84, 98, 'g'], [118, 102, 'b'], [72, 136, 'r'], [102, 130, 'g'], [132, 148, 'r'],
  [92, 160, 'b'], [56, 194, 'g'], [84, 206, 'r'], [116, 192, 'g'], [146, 208, 'b'], [112, 222, 'r']
];

function DecoratedTree() {
  return (
    <svg className="zc-festive-tree" viewBox="0 0 260 270">
      <rect x="90" y="226" width="20" height="34" fill="#7a4a2b" />
      {[...TIERS].reverse().map(({ y, w, h }) => (
        <g key={y}>
          <path className="zc-fx-pine" d={`M100 ${y}L${100 + w} ${y + h}Q100 ${y + h + 16} ${100 - w} ${y + h}Z`} />
          <path className="zc-fx-snow" d={`M100 ${y}L${100 + w * 0.36} ${y + h * 0.36}Q${100 + w * 0.2} ${y + h * 0.3} ${100 + w * 0.12} ${y + h * 0.42}Q100 ${y + h * 0.3} ${100 - w * 0.12} ${y + h * 0.44}Q${100 - w * 0.22} ${y + h * 0.3} ${100 - w * 0.36} ${y + h * 0.36}Z`} />
        </g>
      ))}
      <path className="zc-fx-garland" d="M66 112Q104 128 128 108M50 168Q104 190 150 162M34 218Q104 246 170 214" />
      {BAUBLES.map(([x, y, c]) => <circle key={`${x}-${y}`} className={`zc-fx-bauble is-${c}`} cx={x} cy={y} r="5" />)}
      <path className="zc-fx-star" d="M100 14l6.5 14 15.5 2-11.5 10.5 3 15.5-13.5-7.5-13.5 7.5 3-15.5L78 30l15.5-2Z" />
      <g>
        <rect x="152" y="222" width="44" height="38" rx="3" fill="#c92f3d" /><path d="M171 222h7v38h-7ZM152 236h44v6h-44Z" fill="#f6d27a" />
        <path d="M174 222q-16-16-18-5t18 5q16-16 18-5t-18 5" fill="none" stroke="#f6d27a" strokeWidth="4" />
        <rect x="202" y="234" width="34" height="26" rx="3" fill="#2f8f6b" /><path d="M216 234h6v26h-6Z" fill="#fff" />
        <path d="M219 234q-12-13-14-4t14 4q12-13 14-4t-14 4" fill="none" stroke="#fff" strokeWidth="3.5" />
      </g>
    </svg>
  );
}

function Snowman() {
  return (
    <svg className="zc-festive-snowman" viewBox="0 0 150 190">
      <path d="M38 108L8 84M14 89l-9 3M14 89l1-11M112 108l30-22M136 90l9 4M136 90l0-11" stroke="#7a4a2b" strokeWidth="4" strokeLinecap="round" fill="none" />
      <circle className="zc-fx-body" cx="75" cy="148" r="38" /><circle className="zc-fx-body" cx="75" cy="98" r="28" /><circle className="zc-fx-body" cx="75" cy="56" r="21" />
      <path d="M55 72q20 12 40 0l2 9q-22 13-44 0ZM88 78l12 26-10 4-10-27Z" fill="#c92f3d" />
      <path d="M53 44Q56 14 84 12q18 0 20 20-8-8-13-4l6 16Z" fill="#c92f3d" /><rect x="49" y="38" width="52" height="10" rx="5" fill="#fff" stroke="#cfdbe4" /><circle cx="104" cy="33" r="6" fill="#fff" stroke="#cfdbe4" />
      <g fill="#26323a"><circle cx="67" cy="55" r="2.5" /><circle cx="83" cy="55" r="2.5" /><circle cx="75" cy="98" r="3" /><circle cx="75" cy="112" r="3" /></g>
      <path d="M75 60l19 4-19 4Z" fill="#f08a3c" />
    </svg>
  );
}

export function FestiveDecor() {
  const { settings } = useSettings();
  if (!festiveDecorEnabled(settings)) return null;
  return (
    <div className="zc-festive-decor" aria-hidden="true" data-testid="festive-decor">
      <div className="zc-festive-lights" />
      <div className="zc-festive-forest" />
      <svg className="zc-festive-ground" viewBox="0 0 1440 90" preserveAspectRatio="none"><path d="M0 40Q240 0 520 34T1010 30T1440 22V90H0Z" /></svg>
      <DecoratedTree />
      <Snowman />
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className={`zc-festive-flake${f.star ? ' is-star' : ''}`}
          style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s` }}
        />
      ))}
    </div>
  );
}

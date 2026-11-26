export type Lang = 'ja' | 'en';

const ja = {
  title: 'Boids Lake',
  subtitle: '夕暮れの湖で群れるツバメと魚',
  panel: '設定',
  help: '操作とヒント',
  langToggle: 'EN',
  source: 'GitHub',
  // sections
  secView: '表示',
  secFlock: '群れ',
  secRules: 'ルールとパラメータ',
  secPitfalls: 'よくある失敗を体験',
  secPerf: '性能',
  // view
  debug: 'デバッグ表示（1羽の力）',
  goalPath: 'ゴールの軌道',
  spots: 'ゴールのコピー（遅れ）',
  grid: '空間グリッド',
  vectors: '速度ベクトル',
  walls: 'ソフトウォール',
  follow: 'カメラで追う',
  focusKind: '注目する群れ',
  bird: 'ツバメ',
  fish: '魚',
  timeScale: '時間の速さ',
  // flock
  birds: 'ツバメの数',
  fishCount: '魚の数',
  autoSkim: 'ときどきツバメが水面をかすめる',
  skyScare: '空を長押しでツバメも驚く（拡張）',
  skimNow: 'ツバメを水面へ',
  // rules
  separation: '分離',
  alignment: '整列',
  cohesion: '結合',
  neighborRadius: '近傍の半径',
  personalSpace: 'パーソナルスペース',
  goalWeight: 'ゴールの重み',
  slack: 'スラック（許す距離）',
  maxSpeed: '最高速度',
  minSpeed: '最低速度',
  maxAccel: '操舵の上限',
  resetRules: '記事の値に戻す',
  // pitfalls
  pfIdentical: '個体差なし → 列になる',
  pfLap: '等速のゴール → 端で急反転',
  pfEdgeWalls: '画面端の壁 → 壁際に固まる',
  pfCohesion: '結合が強すぎる → 団子になる',
  pfMinSpeed: '最低速度が高すぎる → 曲がれない',
  pfFacing: '向きの保持なし → チラつく',
  pfNoteIdentical: '全員が同じ速さ・同じ遅れ。ゴールのコピーが1点に重なり、分離だけが効いて格子状に並びます。',
  pfNoteLap: 'ゴールが一定速度で周回。端で速度が一気に反転するので、群れも急ブレーキ＆急反転します。',
  pfNoteEdgeWalls: 'ゴールの代わりに画面端の壁で閉じ込めます。群れは壁に沿って押し付けられます。',
  pfNoteCohesion: '結合（中心へ寄る力）を8倍に。群れが一塊の団子になります。',
  pfNoteMinSpeed: '最低速度を150 px/sに。ターンで減速できず、大回りします。',
  pfNoteFacing: 'ヒステリシスなしで、x速度の符号だけで向きを決めます。ターン中にスプライトが左右にチラつきます。',
  // perf
  useGrid: '空間グリッドで近傍探索',
  fps: 'FPS',
  simMs: 'シミュレーション',
  renderMs: '描画',
  checks: '距離チェック/tick',
  brute: '総当たりなら',
  // actions
  reset: 'リセット',
  pause: '一時停止',
  resume: '再開',
  stepOnce: '1コマ進める',
  // hints
  hintWater: '水中を長押し：魚を驚かす',
  hintSky: '空を長押し：ツバメを驚かす',
  hintSkim: 'S：ツバメが水面へ',
  hintDebug: 'Space：デバッグ表示',
  hintHelp: '?：ヘルプ',
  // debug card
  cardTitle: '注目中',
  speed: '速度',
  neighbors: '近傍',
  personal: 'パーソナルスペース',
  lag: '遅れ',
  topSpeed: '最高速度',
  facing: '向き',
  pitch: 'ピッチ',
  fear: '恐怖',
  right: '右',
  left: '左',
  // arrow labels
  lSeparation: '分離',
  lAlignment: '整列',
  lCohesion: '結合',
  lGoal: 'ゴール',
  lFlee: '逃避',
  lWall: '壁',
  lNeighbors: '近傍 30px',
  lNeighborsFish: '近傍 34px',
  lPersonal: 'パーソナルスペース',
  lSlack: 'スラック',
  lPath: 'ゴールの軌道（1/8秒ごと）',
  // toasts
  toastSkim: 'ツバメが水面をかすめます',
  toastNoSkim: 'ちょうど良い位置のツバメがいません。少し待ってからもう一度。',
  toastFocus: '注目を変更しました',
  // help
  helpBody: `
<p>Craig Reynolds の Boids（分離・整列・結合）に、<a href="https://www.spritecook.ai/blog/boids-flocking-birds-fish-2d-game" target="_blank" rel="noopener">SpriteCook の記事</a>の工夫（壁の代わりに振り子のように揺れるゴール、個体ごとの遅れとスラック、必要な所だけのソフトウォール、魚を驚かせる脅威、向きとピッチのヒステリシス）を加えたインタラクティブなデモです。絵はすべてコードで描いています。</p>
<table>
<tr><td>水中を長押し / ドラッグ</td><td>その場所が脅威になり、魚が下へ逃げる</td></tr>
<tr><td>空を長押し</td><td>ツバメが散る（拡張機能）</td></tr>
<tr><td><kbd>S</kbd></td><td>ツバメが1羽、水面をかすめて飛ぶ</td></tr>
<tr><td><kbd>Space</kbd></td><td>デバッグ表示：近傍・力の矢印・ゴールのコピー</td></tr>
<tr><td><kbd>Tab</kbd> / クリック</td><td>注目する個体を変える（デバッグ中にクリックで選択）</td></tr>
<tr><td><kbd>1</kbd> / <kbd>2</kbd></td><td>注目をツバメ／魚に切り替え</td></tr>
<tr><td><kbd>G</kbd> <kbd>C</kbd> <kbd>H</kbd> <kbd>V</kbd> <kbd>W</kbd></td><td>ゴール軌道／ゴールのコピー／グリッド／速度ベクトル／ソフトウォール</td></tr>
<tr><td><kbd>F</kbd></td><td>カメラで注目個体を追う</td></tr>
<tr><td><kbd>P</kbd> / <kbd>.</kbd></td><td>一時停止／1コマ進める</td></tr>
<tr><td><kbd>[</kbd> <kbd>]</kbd></td><td>時間を遅く／速く</td></tr>
<tr><td><kbd>R</kbd></td><td>リセット（新しい乱数シード）</td></tr>
</table>
<p>技術的な解説は <a href="https://github.com/kumi0708/boids-lake#readme" target="_blank" rel="noopener">GitHub の README</a> にまとめています。</p>`,
  close: '閉じる',
};

export type Strings = typeof ja;

const en: Strings = {
  title: 'Boids Lake',
  subtitle: 'Swallows and fish flocking over a sunset lake',
  panel: 'Settings',
  help: 'Controls & tips',
  langToggle: '日本語',
  source: 'GitHub',
  secView: 'View',
  secFlock: 'Flock',
  secRules: 'Rules & parameters',
  secPitfalls: 'Try the common pitfalls',
  secPerf: 'Performance',
  debug: 'Debug view (one agent’s forces)',
  goalPath: 'Goal path',
  spots: 'Goal copies (lag)',
  grid: 'Spatial grid',
  vectors: 'Velocity vectors',
  walls: 'Soft walls',
  follow: 'Follow with camera',
  focusKind: 'Focus on',
  bird: 'Swallows',
  fish: 'Fish',
  timeScale: 'Time scale',
  birds: 'Swallows',
  fishCount: 'Fish',
  autoSkim: 'A swallow skims the lake now and then',
  skyScare: 'Holding in the sky startles swallows (extension)',
  skimNow: 'Send a swallow to skim',
  separation: 'Separation',
  alignment: 'Alignment',
  cohesion: 'Cohesion',
  neighborRadius: 'Neighbour radius',
  personalSpace: 'Personal space',
  goalWeight: 'Goal weight',
  slack: 'Slack',
  maxSpeed: 'Max speed',
  minSpeed: 'Min speed',
  maxAccel: 'Steering cap',
  resetRules: 'Back to the article values',
  pfIdentical: 'Identical agents → rows',
  pfLap: 'Even-speed goal → sharp reversals',
  pfEdgeWalls: 'Walls at the edges → bunching',
  pfCohesion: 'Too much cohesion → a tight ball',
  pfMinSpeed: 'Min speed too high → can’t slow into turns',
  pfFacing: 'No facing hold → flicker',
  pfNoteIdentical: 'Same top speed and lag for everyone: all goal copies collapse to one point and only separation is left, so the flock forms a lattice.',
  pfNoteLap: 'The goal laps at constant speed, so its velocity flips at the ends and the flock brakes and reverses sharply.',
  pfNoteEdgeWalls: 'Walls at the screen edges instead of a goal: the flock gets pressed along them.',
  pfNoteCohesion: 'Cohesion ×8: the flock collapses into one tight ball.',
  pfNoteMinSpeed: 'Min speed 150 px/s: birds cannot slow into the turns and swing wide.',
  pfNoteFacing: 'Facing from the sign of x speed only, no hysteresis: sprites flicker mid-turn.',
  useGrid: 'Spatial grid neighbour search',
  fps: 'FPS',
  simMs: 'Simulation',
  renderMs: 'Rendering',
  checks: 'Distance checks / tick',
  brute: 'Brute force would be',
  reset: 'Reset',
  pause: 'Pause',
  resume: 'Resume',
  stepOnce: 'Step one tick',
  hintWater: 'Hold in the water: scare the fish',
  hintSky: 'Hold in the sky: startle the swallows',
  hintSkim: 'S: a swallow skims the lake',
  hintDebug: 'Space: debug view',
  hintHelp: '?: help',
  cardTitle: 'Focus',
  speed: 'Speed',
  neighbors: 'Neighbours',
  personal: 'Personal space',
  lag: 'Lag',
  topSpeed: 'Top speed',
  facing: 'Facing',
  pitch: 'Pitch',
  fear: 'Fear',
  right: 'right',
  left: 'left',
  lSeparation: 'separation',
  lAlignment: 'alignment',
  lCohesion: 'cohesion',
  lGoal: 'goal',
  lFlee: 'flee',
  lWall: 'wall',
  lNeighbors: 'neighbours 30px',
  lNeighborsFish: 'neighbours 34px',
  lPersonal: 'personal space',
  lSlack: 'slack',
  lPath: 'goal path (every 1/8 s)',
  toastSkim: 'A swallow is skimming the lake',
  toastNoSkim: 'No swallow is in a good spot yet. Try again in a moment.',
  toastFocus: 'Focus changed',
  helpBody: `
<p>An interactive take on Craig Reynolds’ boids (separation, alignment, cohesion) with the tricks from the <a href="https://www.spritecook.ai/blog/boids-flocking-birds-fish-2d-game" target="_blank" rel="noopener">SpriteCook article</a>: a swinging goal instead of walls, per-agent lag and slack, soft walls only where needed, a threat that scares the fish, and facing/pitch hysteresis for small sprites. All the art is drawn in code.</p>
<table>
<tr><td>Hold / drag in the water</td><td>That spot becomes a threat; fish flee downwards</td></tr>
<tr><td>Hold in the sky</td><td>Startles the swallows (extension)</td></tr>
<tr><td><kbd>S</kbd></td><td>One swallow skims across the lake</td></tr>
<tr><td><kbd>Space</kbd></td><td>Debug view: neighbours, force arrows, goal copy</td></tr>
<tr><td><kbd>Tab</kbd> / click</td><td>Change the focus agent (click to pick while debugging)</td></tr>
<tr><td><kbd>1</kbd> / <kbd>2</kbd></td><td>Focus on swallows / fish</td></tr>
<tr><td><kbd>G</kbd> <kbd>C</kbd> <kbd>H</kbd> <kbd>V</kbd> <kbd>W</kbd></td><td>Goal path / goal copies / grid / velocities / soft walls</td></tr>
<tr><td><kbd>F</kbd></td><td>Follow the focus agent with the camera</td></tr>
<tr><td><kbd>P</kbd> / <kbd>.</kbd></td><td>Pause / step one tick</td></tr>
<tr><td><kbd>[</kbd> <kbd>]</kbd></td><td>Slower / faster time</td></tr>
<tr><td><kbd>R</kbd></td><td>Reset with a new random seed</td></tr>
</table>
<p>The technical write-up is in the <a href="https://github.com/kumi0708/boids-lake/blob/main/README.en.md" target="_blank" rel="noopener">README on GitHub</a>.</p>`,
  close: 'Close',
};

export const STRINGS: Record<Lang, Strings> = { ja, en };

export function detectLang(param: string | null): Lang {
  if (param === 'ja' || param === 'en') return param;
  try {
    const saved = localStorage.getItem('boids-lake:lang');
    if (saved === 'ja' || saved === 'en') return saved;
  } catch {
    // Storage may be unavailable (private mode); fall through.
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return nav.toLowerCase().startsWith('ja') || nav === '' ? 'ja' : 'en';
}

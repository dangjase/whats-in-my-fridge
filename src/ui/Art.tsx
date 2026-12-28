import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import type { Recipe } from '../domain/recipes';

const ink = '#234A37';
const green = '#397D4A';
const lime = '#91BE54';
const cream = '#FFFDF5';
const tomato = '#E86641';
const amber = '#FFBE4C';

function Spark({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <Path
      transform={`translate(${x} ${y}) scale(${scale})`}
      d="M0-13Q1-1 10 0Q1 2 0 13Q-1 2-10 0Q-1-1 0-13"
      fill={amber}
    />
  );
}

export function Kitchen() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 340 250" aria-hidden={true}>
      <Ellipse cx="168" cy="134" rx="136" ry="105" fill="#E6EEDB" />
      <Ellipse cx="165" cy="225" rx="141" ry="10" fill="#CFDDBF" />
      <Spark x={61} y={104} />
      <Spark x={83} y={73} scale={0.6} />
      <Spark x={268} y={68} />
      <Spark x={290} y={89} scale={0.6} />
      <G stroke={ink} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <Rect x="108" y="208" width="16" height="18" rx="5" fill={ink} />
        <Rect x="209" y="208" width="16" height="18" rx="5" fill={ink} />
        <Rect x="97" y="39" width="143" height="179" rx="22" fill="#61A486" />
        <Rect x="97" y="39" width="129" height="179" rx="21" fill="#AFE0BD" />
        <Path d="M108 62Q108 50 121 50H188" stroke="#E7FAE0" fill="none" strokeWidth={5} />
        <Path d="M98 112H239" />
        <Path d="M98 117H225" stroke="#76B594" />
        <Rect x="110" y="79" width="7" height="22" rx="3.5" fill={cream} strokeWidth={2} />
        <Rect x="110" y="128" width="7" height="32" rx="3.5" fill={cream} strokeWidth={2} />
        <Ellipse cx="147" cy="80" rx="2.5" ry="4.5" fill={ink} />
        <Ellipse cx="185" cy="80" rx="2.5" ry="4.5" fill={ink} />
        <Path d="M159 86Q166 96 173 86" fill="none" />
        <Ellipse cx="135" cy="90" rx="8" ry="4" fill="#FFAB86" stroke="none" />
        <Ellipse cx="197" cy="90" rx="8" ry="4" fill="#FFAB86" stroke="none" />
        <G transform="rotate(10 184 153)" strokeWidth={2}>
          <Rect x="162" y="135" width="41" height="45" rx="3" fill="#FFF4C9" />
          <Path d="M170 150H194M170 158H188M170 166H181" stroke="#BDA667" />
          <Circle cx="182" cy="135" r="6" fill={tomato} />
        </G>
        <Path d="M145 39C131 21 146 15 156 27C165 1 191 10 187 25Q206 23 196 39Z" fill={lime} />
        <Path d="M153 31L159 38M174 25L168 38M185 33L180 38" fill="none" strokeWidth={2} />
        <G transform="rotate(-12 80 185)">
          <Path
            d="M74 182Q45 175 53 145C57 135 69 139 72 153Q72 116 86 125Q99 131 88 156C108 126 121 151 105 167L90 185"
            fill={green}
          />
          <Path d="M66 159L79 182M83 144L83 180M98 156L88 183" stroke="#C8E385" fill="none" strokeWidth={2} />
          <Path d="M57 187Q55 169 64 167Q77 165 87 187L105 208L83 219Z" fill="#FB913F" />
          <Path d="M65 188L74 183M72 199L79 195" strokeWidth={2} />
        </G>
        <Path d="M30 181Q35 227 76 227Q118 227 123 181Z" fill={cream} />
        <Path d="M34 194Q78 201 119 194" stroke="#5B88AF" fill="none" strokeWidth={5} />
        <Path d="M44 208Q76 214 109 208" stroke="#5B88AF" fill="none" strokeWidth={2} />
        <Path d="M244 190Q236 165 246 141L259 135L270 143L265 190" fill={cream} />
        <Rect x="244" y="129" width="25" height="12" rx="3" fill={tomato} />
        <Path d="M227 185L278 179L288 226L224 226Z" fill="#E2A565" />
        <Path d="M226 185L230 176L241 182L250 175L258 181L272 174L278 179L270 224" fill="#FAD699" />
        <Path
          d="M257 189C237 176 231 207 247 220C265 234 303 226 305 205C308 186 288 177 272 188Z"
          fill={tomato}
        />
        <Path
          d="M271 188Q262 184 251 190L267 193L265 202L277 193L289 195L279 188L286 180L274 184L269 174Z"
          fill={green}
          strokeWidth={2}
        />
        <Path d="M249 203Q248 199 252 197" stroke="#FFB08A" strokeWidth={4} fill="none" />
      </G>
    </Svg>
  );
}

export function Dish({ dish, size = 135 }: { dish: Recipe['dish']; size?: number }) {
  const leafy = dish === 'greens' || dish === 'salad';
  const soup = dish === 'soup';
  const noodles = dish === 'noodles';
  const egg = dish === 'eggs';
  const tofu = soup || dish === 'tofu';
  return (
    <Svg width={size} height={size} viewBox="0 0 170 170" aria-hidden={true}>
      <Ellipse cx="87" cy="140" rx="65" ry="9" fill="#203D2920" />
      <Spark x={24} y={52} scale={0.8} />
      <Spark x={40} y={36} scale={0.6} />
      <G strokeLinecap="round" strokeLinejoin="round">
        <Path d="M100 80L147 18M112 76L165 31" stroke="#78462B" strokeWidth={6} />
        <Path d="M100 80L147 18M112 76L165 31" stroke="#DFA260" strokeWidth={3} />
        <Path
          d="M15 83Q23 139 84 143Q144 139 154 83Z"
          fill={soup ? '#CE583B' : '#F8F9EE'}
          stroke={ink}
          strokeWidth={3}
        />
        <Path
          d="M20 99C43 126 127 126 148 99M28 114Q82 149 141 114"
          fill="none"
          stroke={soup ? '#FFE7B9' : '#517EA3'}
          strokeWidth={4}
        />
        <Ellipse cx="84.5" cy="81" rx="70" ry="30" fill={cream} stroke={ink} strokeWidth={3} />
        <Ellipse cx="84" cy="82" rx="63" ry="24" fill={leafy ? '#79A348' : soup ? '#BE773C' : '#F5AC55'} />
        {!soup && !leafy && (
          <Path
            d="M24 85Q23 71 34 69Q38 56 49 58Q57 44 70 51Q84 40 102 51Q113 47 121 60Q139 62 141 82Q110 104 71 101Q40 101 24 85"
            fill={tofu ? '#FAE8BB' : '#F2984E'}
          />
        )}
        {leafy &&
          [0, 1, 2, 3, 4, 5].map((i) => (
            <G
              key={i}
              transform={`translate(${43 + (i % 3) * 34} ${60 + Math.floor(i / 3) * 17}) rotate(${i * 37})`}
            >
              <Ellipse rx="23" ry="12" fill={i % 2 ? green : lime} stroke="#316442" strokeWidth={2} />
              <Path d="M-23 0H11M2 0L8-6M-7 0L1 6" stroke="#D6EF9A" strokeWidth={3} />
            </G>
          ))}
        {noodles &&
          [0, 1, 2, 3, 4].map((i) => (
            <Path
              key={i}
              d={`M36 ${61 + i * 7} q20 -19 41 0t50 0`}
              stroke="#FFE3A4"
              strokeWidth={5}
              fill="none"
            />
          ))}
        {!leafy &&
          !tofu &&
          !noodles &&
          Array.from({ length: 36 }, (_, i) => (
            <Rect
              key={i}
              width={egg ? 14 : 8}
              height={egg ? 9 : 4}
              rx={3}
              fill={i % 3 === 0 ? '#D44E30' : i % 2 ? '#FFE49C' : '#FFB248'}
              transform={`translate(${32 + ((i * 23) % 96)} ${56 + ((i * 13) % 39)}) rotate(${i * 41})`}
            />
          ))}
        {tofu &&
          [
            [47, 70],
            [82, 86],
            [108, 62],
            [72, 56],
            [119, 83],
          ].map(([x, y], i) => (
            <G key={i} transform={`translate(${x} ${y}) rotate(${15 * i - 30})`}>
              <Rect
                x="-12"
                y="-10"
                width="24"
                height="20"
                rx="3"
                fill="#E5AD63"
                stroke="#A97339"
                strokeWidth={1.5}
              />
              <Rect x="-12" y="-12" width="22" height="16" rx="3" fill="#FFF2C7" />
            </G>
          ))}
        {Array.from({ length: 13 }, (_, i) => (
          <Ellipse
            key={i}
            rx={4}
            ry={2.4}
            fill={i % 2 ? '#A8D362' : '#FFFFB1'}
            stroke={i % 2 ? green : '#579846'}
            strokeWidth={2}
            transform={`translate(${35 + ((i * 31) % 97)} ${53 + ((i * 19) % 42)}) rotate(${i * 47})`}
          />
        ))}
        <Path d="M65 35Q58 28 65 21T65 8M83 34Q77 28 84 21" stroke="#759985" strokeWidth={3} fill="none" />
      </G>
    </Svg>
  );
}

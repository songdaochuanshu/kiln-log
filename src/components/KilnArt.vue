<template>
  <svg class="landscape" viewBox="0 0 600 340" aria-hidden="true">
    <defs>
      <radialGradient id="heat">
        <stop stop-color="#ffbe57" /><stop offset=".32" stop-color="#fc6217" />
        <stop offset="1" stop-color="#c34314" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="fire" x2="0" y2="1">
        <stop stop-color="#ea4a16" /><stop offset=".8" stop-color="#ff9b2a" />
        <stop offset="1" stop-color="#ffdb85" />
      </linearGradient>
      <pattern id="bricks" width="61" height="30" patternUnits="userSpaceOnUse">
        <path d="M0 1L61 0M0 15L61 16M9 1V15M41 15V30" stroke="#ac653d" opacity=".55" fill="none" />
        <path d="M12 4H45M24 7H34M48 19H59M0 18H19" stroke="#d47a42" opacity=".24" />
      </pattern>
      <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse">
        <path d="M0 6L6 0" stroke="#f09a59" opacity=".32" />
      </pattern>
      <g id="pine" fill="#231f1a" stroke="#8b6445" stroke-width="1.1" stroke-linejoin="round">
        <path d="M0 0L-2 -73M0 -94L-10 -67L-4 -70L-17 -50L-9 -53L-23 -32L-9 -37L-27 -18L-2 -25L20 -20L12 -32L25 -30L8 -50L17 -48L6 -68L12 -64Z" />
        <path d="M-20 -23L-2 -35L13 -29M-12 -44L0 -54M-6 -60L0 -69" fill="none" />
      </g>
      <g id="log" stroke="#e48f4f" stroke-width="1.5" fill="#352116">
        <path d="M0 -10L52 -21L59 -15L57 -3L0 10Z" />
        <path d="M12 -4L42 -12M18 0L54 -10M29 2L48 -3" />
        <circle r="10" /><path d="M-4 4Q-9 -5 0 -6T4 5L1 2L9 -3" fill="none" />
      </g>
    </defs>
    <circle cx="426" cy="116" r="69" fill="#b64b27" />
    <circle cx="426" cy="116" r="69" fill="url(#hatch)" />
    <g stroke="#926346" stroke-linejoin="round">
      <path fill="#30241d" d="M85 229L161 153L181 160L277 91L310 114L338 108L385 140L427 130L510 78L522 83L597 154V263Z" />
      <path fill="url(#hatch)" d="M198 165L277 91L263 132L289 124L231 182M416 151L510 78L488 116L501 113L443 165" />
      <path fill="#211d19" d="M35 265L137 206L188 211L252 169L369 185L455 143L474 152L530 128L600 175V271Z" />
    </g>
    <use href="#pine" transform="translate(510 228) scale(.96)" />
    <use href="#pine" transform="translate(542 231) scale(1.43)" />
    <use href="#pine" transform="translate(575 247) scale(.89)" />
    <use href="#pine" transform="translate(152 249) scale(1.2)" />
    <use href="#pine" transform="translate(114 262) scale(.81)" />
    <g stroke="#db8750" fill="none" stroke-linecap="round">
      <path opacity=".55" d="M413 51C388 19 323 62 290 25M407 46C368 24 341 69 268 40M382 34C341 33 338 11 320 11" />
      <path d="M49 271L517 258L589 271M99 282L375 289L559 277M195 299H410M252 307L320 308" />
      <path stroke-width="2" fill="#2b1e18" d="M393 162L404 59L444 58L458 161Z" />
      <path fill="url(#bricks)" d="M393 162L404 59L444 58L458 161Z" />
      <path fill="#251f19" d="M399 57L450 55V65L399 66Z" />
      <path stroke-width="2.5" fill="#30221a" d="M171 266C163 180 214 129 276 125C341 117 452 87 483 183L499 254L411 267Z" />
      <path fill="url(#bricks)" d="M171 266C163 180 214 129 276 125C341 117 452 87 483 183L499 254L411 267Z" />
      <path fill="url(#hatch)" d="M280 125Q365 101 393 262L417 260Q400 119 317 120Z" />
      <path stroke-width="3" d="M170 265C166 92 377 72 390 267M179 259C174 104 367 80 382 261" />
      <path fill="#eb6928" d="M410 199L425 196L428 215L412 218ZM450 191L463 188L467 206L453 210Z" />
      <path fill="#1b1815" stroke-width="2" d="M200 267V227A80 80 0 0 1 360 227V267Z" />
      <path v-for="n in 15" :key="n" :transform="'rotate(' + (n * 12 - 96) + ' 280 227)'"
        d="M274 166L272 149L288 149L286 166Z" fill="#63321e" />
      <path d="M201 228H359M201 245H359" />
      <path fill="#3f1c10" stroke="#ff8034" stroke-width="3" d="M221 266V226A59 59 0 0 1 339 226V266Z" />
    </g>
    <ellipse cx="280" cy="246" rx="107" ry="75" fill="url(#heat)" opacity=".78" />
    <path fill="url(#fire)" d="M244 263Q222 237 240 217Q240 234 253 233C236 203 283 191 268 166C309 189 272 209 300 218Q317 211 306 193Q341 217 319 246L332 233Q335 248 318 264Z" />
    <path fill="#ffe497" d="M258 260Q246 249 258 232Q259 243 271 242Q263 224 283 206Q277 221 296 237L307 225Q316 248 296 263Z" />
    <path stroke="#321a0e" stroke-width="8" d="M234 268L319 253M253 249L322 270" />
    <path stroke="#ffb34c" stroke-width="2" d="M229 264L318 250M254 245L318 264" />
    <use href="#log" x="396" y="271" /><use href="#log" x="417" y="272" />
    <use href="#log" x="439" y="272" /><use href="#log" x="407" y="254" />
    <use href="#log" x="428" y="253" /><use href="#log" x="418" y="235" />
    <path stroke="#ff7839" stroke-width="3" stroke-linecap="round"
      d="M171 108l4 -5M205 144l3 -5M236 90l2 -2M309 73l3 -3M330 94l2 -5M142 79l2 -2M230 55l2 -3M191 75l2 -2M188 193l3 -2M373 30l4 -1M527 62l3 -1M109 136l2 -2M235 211l2 -3M284 162l1 -2M307 182l1 -4" />
  </svg>
</template>

<style scoped>
.landscape {
  position: absolute; z-index: -1; width: 55%; right: -2%; bottom: 0;
  mask-image: linear-gradient(90deg, transparent, black 23%, black 91%, transparent);
}
@media (max-width: 620px) {
  .landscape { width: 78%; right: -5%; mask-image: linear-gradient(90deg, transparent 4%, black 34%, black 90%, transparent); }
}
</style>

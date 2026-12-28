<template>
  <svg width="48" height="54" viewBox="-24 -42 48 54" aria-hidden="true">
    <g class="flame">
      <path fill="#ff641d" d="M0 3C-12 2-14-8-9-15c0 5 3 6 4 6-4-11 8-12 5-23C12-21 3-16 9-11l3-6C17-6 10 2 0 3Z"/>
      <path fill="#ffe796" d="M0 3q-8-3-4-11l2 4q5-6 3-12Q13-1 0 3Z"/>
    </g>
    <path class="embers" stroke="#ffbd6c" stroke-width="2" stroke-linecap="round" d="m-12-5-2-3M6-20l1-3m7 16 2-2M-5-17l-1-2"/>
  </svg>
</template>

<style scoped>
svg { display: none; position: absolute; margin: -42px 0 0 -24px; pointer-events: none; }
@media (prefers-reduced-motion: no-preference) {
  svg { display: block; }
  .flame { animation: flare .68s ease-out both; }
  .embers { animation: lift .86s ease-out both; }
  @keyframes flare {
    from { transform: scale(.22); }
    38% { transform: scale(.87) skewX(9deg); }
    to { opacity: 0; transform: scale(.45, 1) skewX(-8deg); }
  }
  @keyframes lift {
    from { opacity: 0; transform: translateY(8px) scale(.5); }
    40% { opacity: 1; }
    to { opacity: 0; transform: translateY(-16px); }
  }
}
</style>

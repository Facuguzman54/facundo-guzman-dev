export const COPY = {
  pageTitle: 'Facu',
  signature: 'FACU',
  worldSignText: 'HOLA! SOY FACU',
  worldSignRutear: 'Vamos a Rutear',
  worldSignApp: 'Vamos a desarrollar una APP',

  welcome: {
    title: '¡Hola! Soy Facu',
    subtitle: 'Arrancá la moto, explorá el terreno y atrapá a Cody.',
    startButton: 'ARRANCAR',
    rotateHint: 'Rotá el celular a horizontal para jugar mejor'
  },

  hud: {
    initialToast: 'Cody anda suelto por ahí. Atrápalo 6 veces 🐾',
    codyCompassPrefix: 'Cody 🐾'
  },

  surfaces: {
    trail: 'HUELLA',
    dirt: 'TIERRA',
    rock: 'MONTAÑA',
    grass: 'CÉSPED',
    wood: 'MADERA'
  },

  toasts: {
    codyCatch: (catches: number, total: number) =>
      `🐾 ¡Atrapaste a Cody! (${catches}/${total}) +150`,
    codyFaster: '🐕 ¡Ahora Cody corre más rápido!',
    truckChaseStart: '🍅 ¡Ojo! El camión de tomates se volvió loco y viene por vos',
    truckHit: '🍅💥 ¡Te llevó puesto el camión de tomates!',
    crash: '💥 ¡Tremendo palo! Reincorporando...',
    jump: '¡Salto! +25',
    rampJump: (combo: number) =>
      combo > 1 ? `🚀 ¡Salto x${combo}! +${40 * combo}` : '🚀 ¡Buen salto! +40',
    cactusSmash: '🌵 +50',
    barrelSmash: '🛢️ +40',
    resetBike: 'Moto de vuelta al inicio.',
    zondaStart: '💨 Se levantó viento Zonda...',
    zondaEnd: '🌤️ Aflojó el viento.',
    timeSunset: '🌅 Modo atardecer',
    timeDay: '☀️ Modo día',
    timeNight: '🌙 Cayó la noche...',
    cameraFirstPerson: '🏍️ Vista primera persona',
    cameraIsometric: '🎥 Vista isométrica',
    qualityAutoLow: '⚡ Modo rendimiento activado automáticamente',
    qualityChanged: (tier: 'high' | 'medium' | 'low') =>
      tier === 'low'
        ? '⚡ Gráficos: BAJO (máxima fluidez)'
        : tier === 'medium'
        ? '⚡ Gráficos: MEDIO'
        : '✨ Gráficos: ALTO',
    secretTrex: '🦖 ERR_INTERNET_DISCONNECTED — ¡Encontraste al T-Rex! +300',
    secretBochas: '🪨 ¡Golpeaste las bochas gigantes! +200',
    secretPier: '🌊 ¡Llegaste al final del muelle! +200',
    secretMirador: '🏔️ ¡Coronaste un mirador en la cumbre! +250',
    miradorBonus: (alt: number) => `🏔️ ¡Mirador a +${alt}m! +150`
  },

  modals: {
    victoryBadge: '🐾 RECORRIDO COMPLETADO',
    leaderboardBadge: '🏆 RANKING',
    title: 'Tabla de Puntajes',
    savedFeedback: '¡Puntaje guardado!',
    savingFeedback: 'Guardando...',
    saveErrorFallback: 'Guardado localmente (sin conexión al servidor).'
  }
} as const;

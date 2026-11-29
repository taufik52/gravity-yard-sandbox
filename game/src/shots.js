// Screenshot scenes for Gravity Yard (?shot=start|build|collapse|play&seed=N).
// Each scene plays the real physics forward a fixed number of steps from a
// seeded layout, so every screenshot is a true render of the game's own code.
(function () {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cart(api, x, y) {
    // a little cart: a plank body with two wheel bodies pinned to its ends
    var M = window.Matter;
    var beam = api.spawnBeam(x, y, 0);
    var w1 = api.spawnWheel(x - 52, y + 22);
    var w2 = api.spawnWheel(x + 52, y + 22);
    [w1, w2].forEach(function (w, i) {
      var c = M.Constraint.create({
        bodyA: beam, pointA: { x: i === 0 ? -52 : 52, y: 10 },
        bodyB: w, pointB: { x: 0, y: 0 },
        stiffness: 1, length: 0,
      });
      M.Composite.add(api.world, c);
    });
    return { beam: beam, wheels: [w1, w2] };
  }

  window.GravityShots = {
    // Cover: a tidy little yard — a neat stack, two steel balls, beam leaning.
    start: function (api, seed) {
      var rng = mulberry32(seed);
      api.spawnBlock(300, 652, 0);
      api.spawnBlock(300, 596, 0);
      api.spawnBlock(300, 540, 0);
      api.spawnBeam(300, 500, 0.12);
      api.spawnBall(420, 650);
      api.spawnBall(480, 650);
      api.spawnWheel(900, 650);
      api.spawnBlock(950, 652, 0);
      api.spawnBlock(950, 596, (rng() - 0.5) * 0.1);
      api.step(40);
    },

    // A bridge mid-build: two block pillars, planks across, a ball rolling over,
    // one crate still falling into place.
    build: function (api, seed) {
      var rng = mulberry32(seed);
      var i;
      for (i = 0; i < 3; i++) {
        api.spawnBlock(480, 652 - i * 57, 0);
        api.spawnBlock(820, 652 - i * 57, 0);
      }
      api.spawnBeam(560, 500, 0.02);
      api.spawnBeam(720, 500, -0.02);
      api.spawnBeam(650, 470, 0);
      var ball = api.spawnBall(520, 480);
      window.Matter.Body.setVelocity(ball, { x: 5, y: 0 });
      api.spawnBlock(650, 300, (rng() - 0.5) * 0.4);
      api.spawnBall(950, 620);
      api.spawnWheel(180, 530);
      api.step(55);
    },

    // The money shot: a tall tower taking a cannonball, blocks already flying.
    collapse: function (api, seed) {
      var rng = mulberry32(seed);
      var x = 700, y = 652;
      var row, i;
      for (row = 0; row < 7; row++) {
        var n = row % 2 === 0 ? 3 : 2;
        for (i = 0; i < n; i++) {
          api.spawnBlock(x + (i - (n - 1) / 2) * 58, y - row * 57, (rng() - 0.5) * 0.04);
        }
      }
      api.spawnBeam(x, y - 7 * 57 - 8, 0);
      api.spawnBlock(x - 120, 652, 0.3); // already toppled
      api.spawnBeam(x + 150, 640, 0.9);  // already toppled
      api.spawnBall(560, 640);
      // cannonball straight at the tower's midriff
      var ball = api.spawnCannonBall(150, 480, 24, -2);
      window.Matter.Body.setVelocity(ball, { x: 24, y: -2 });
      api.quake();
      api.step(95);
    },

    // A cart launching off a ramp, mid-air, balls bouncing everywhere.
    play: function (api, seed) {
      var rng = mulberry32(seed);
      var M = window.Matter;
      // static launch ramp
      var ramp = M.Bodies.rectangle(330, 600, 320, 16, { isStatic: true, angle: -0.42, friction: 0.4 });
      M.Composite.add(api.world, ramp);
      var c = cart(api, 300, 520);
      M.Body.setVelocity(c.beam, { x: 9, y: -6 });
      M.Body.setAngularVelocity(c.beam, 0.15);
      c.wheels.forEach(function (w) { M.Body.setVelocity(w, { x: 9, y: -6 }); });
      api.spawnBall(640, 300);
      api.spawnBall(760, 220);
      api.spawnBall(880, 420);
      api.spawnWheel(1020, 630);
      api.spawnBlock(560, 652, 0.2);
      api.spawnBlock(560, 596, -0.15);
      api.spawnBeam(760, 640, 0.5);
      api.step(75);
    },
  };
})();

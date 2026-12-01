/* global AFRAME, THREE */

/*
 * navigation_01.js – staigāšana pa navmesh (A-Frame 1.8). Pilns piemērs: Piemeri/navmesh/index.html
 * Vadība: W A S D / bultiņas, vilkt = skatīties apkārt, klikšķis uz grīdas = aiziet turp.
 *
 * 1. <head>, pēc A-Frame (ceļš no 2026/Vide/<vārds>/index.html):
 *    <script src="../../../Piemeri/navmesh/js/navigation_01.js"></script>
 *
 * 2. Spēlētājs (id="rig" vajag go-to). teleport: false = klikšķis uz grīdas neaizved;
 *    teleportSpeed: slīdēšanas ātrums m/s (0 = vienmēr glide laiks, 600 ms):
 *    <a-entity id="rig" position="0 0 3"
 *        navigation="navmesh: .navmesh; exclude: .nav-hole; pointable: .clickable; teleport: true; teleportSpeed: 4">
 *      <a-entity id="head" camera look-controls position="0 1.6 0"></a-entity>
 *      <a-entity laser-controls="hand: left"></a-entity>
 *      <a-entity laser-controls="hand: right"></a-entity>
 *    </a-entity>
 *
 * 3. Grīda, pa kuru var iet (var būt neredzama), un caurums tajā:
 *    <a-box class="navmesh" position="0 -0.05 0" width="6" height="0.1" depth="6"></a-box>
 *    <a-entity class="navmesh" gltf-model="url(navmesh.glb)" visible="false"></a-entity>
 *    <a-box class="nav-hole" position="1 0 0" width="1" height="0.2" depth="1" visible="false"></a-box>
 *
 * 4. Klikšķināmi objekti (class="clickable"):
 *    <a-sphere class="clickable" hover-highlight go-to="position: 0 0 -4" position="0 1 -2" radius="0.2"></a-sphere>
 *    <a-box class="clickable" unlock-navmesh="target: #tilts" position="-2 0.5 0"></a-box>  (#tilts sākumā bez class="navmesh")
 *
 * navigation parametri: navmesh, exclude, pointable (selektori), speed (2 m/s, taustiņi),
 *   glide (600 ms, slīdēšanas laiks; 0 = uzreiz), teleportSpeed (0 m/s; ja > 0, slīd ar šo ātrumu
 *   glide vietā, tālu – ilgāk), maxSlope (45°), teleport (true). Attiecas arī uz go-to.
 *   Bez klikšķa pārvietošanās: navigation="teleport: false"
 *   Slīdēt 4 m/s:              navigation="teleportSpeed: 4"
 * Notikumi uz rig: navigation-start, navigation-end. unlock-navmesh raida navmesh-unlocked.
 */

/*
 * simple-navmesh-constraint by Ada Rose Cannon
 * https://github.com/AdaRoseCannon/aframe-xr-boilerplate (MIT License, Copyright (c) 2022 Ada Rose Cannon)
 * Local copy so the example works without an extra CDN.
 */

AFRAME.registerComponent("simple-navmesh-constraint", {
  schema: {
    enabled: {
      default: true,
    },
    navmesh: {
      default: "",
    },
    fall: {
      default: 0.5,
    },
    height: {
      default: 1.6,
    },
    exclude: {
      default: "",
    },
    xzOrigin: {
      default: "",
    },
  },

  init: function () {
    this.onSceneUpdated = this.onSceneUpdated.bind(this);

    this.el.sceneEl.addEventListener("child-attached", this.onSceneUpdated);
    this.el.sceneEl.addEventListener("child-detached", this.onSceneUpdated);

    this.objects = [];
    this.excludes = [];
  },

  remove: function () {
    this.el.sceneEl.removeEventListener("child-attached", this.onSceneUpdated);
    this.el.sceneEl.removeEventListener("child-detached", this.onSceneUpdated);
  },

  onSceneUpdated: function (evt) {
    // We already have an update on the way
    if (this.entitiesChanged) {
      return;
    }

    // Don't bother updating if the entity is not relevant to us
    if (
      evt.detail.el.matches(this.data.navmesh) ||
      evt.detail.el.matches(this.data.exclude)
    ) {
      this.entitiesChanged = true;
    }
  },

  updateNavmeshEntities: function () {
    this.objects.length = 0;
    this.excludes.length = 0;

    if (this.data.navmesh.length > 0) {
      for (const navmesh of document.querySelectorAll(this.data.navmesh)) {
        this.objects.push(navmesh.object3D);
      }
    }

    if (this.objects.length === 0) {
      console.warn("simple-navmesh-constraint: Did not match any elements");
    } else if (this.data.exclude.length > 0) {
      for (const excluded of document.querySelectorAll(this.data.exclude)) {
        this.objects.push(excluded.object3D);
        this.excludes.push(excluded);
      }
    }

    this.entitiesChanged = false;
  },

  update: function () {
    this.lastPosition = null;
    this.xzOrigin = this.data.xzOrigin
      ? this.el.querySelector(this.data.xzOrigin)
      : this.el;

    this.updateNavmeshEntities();
  },

  tick: (function () {
    const nextPosition = new THREE.Vector3();
    const tempVec = new THREE.Vector3();
    const scanPattern = [
      [0, 1], // Default the next location
      [0, 0.5], // Check that the path to that location was fine
      [30, 0.4], // A little to the side shorter range
      [-30, 0.4], // A little to the side shorter range
      [60, 0.2], // Moderately to the side short range
      [-60, 0.2], // Moderately to the side short range
      [80, 0.06], // Perpendicular very short range
      [-80, 0.06], // Perpendicular very short range
    ];
    const down = new THREE.Vector3(0, -1, 0);
    const raycaster = new THREE.Raycaster();
    const gravity = -1;
    const maxYVelocity = 0.5;
    const results = [];
    let yVel = 0;
    let firstTry = true;

    return function tick(time, delta) {
      if (this.data.enabled === false) return;
      if (this.entitiesChanged) {
        this.updateNavmeshEntities();
      }
      if (this.lastPosition === null) {
        firstTry = true;
        this.lastPosition = new THREE.Vector3();
        this.xzOrigin.object3D.getWorldPosition(this.lastPosition);
        if (this.data.xzOrigin)
          this.lastPosition.y -= this.xzOrigin.object3D.position.y;
      }

      const el = this.el;
      if (this.objects.length === 0) return;

      this.xzOrigin.object3D.getWorldPosition(nextPosition);
      if (this.data.xzOrigin)
        nextPosition.y -= this.xzOrigin.object3D.position.y;
      if (nextPosition.distanceTo(this.lastPosition) <= 0.01) return;

      let didHit = false;
      // So that it does not get stuck it takes as few samples around the user and finds the most appropriate
      scanPatternLoop: for (const [angle, distance] of scanPattern) {
        tempVec.subVectors(nextPosition, this.lastPosition);
        tempVec.applyAxisAngle(down, (angle * Math.PI) / 180);
        tempVec.multiplyScalar(distance);
        tempVec.add(this.lastPosition);
        tempVec.y += maxYVelocity;
        tempVec.y -= this.data.height;
        raycaster.set(tempVec, down);
        raycaster.far =
          this.data.fall > 0 ? this.data.fall + maxYVelocity : Infinity;
        raycaster.intersectObjects(this.objects, true, results);

        if (results.length) {
          // If it hit something we want to avoid then ignore it and stop looking
          for (const result of results) {
            if (this.excludes.includes(result.object.el)) {
              results.splice(0);
              continue scanPatternLoop;
            }
          }
          const hitPos = results[0].point;
          results.splice(0);
          hitPos.y += this.data.height;
          if (nextPosition.y - (hitPos.y - yVel * 2) > 0.01) {
            yVel += Math.max(gravity * delta * 0.001, -maxYVelocity);
            hitPos.y = nextPosition.y + yVel;
          } else {
            yVel = 0;
          }
          tempVec.copy(hitPos);
          this.xzOrigin.object3D.parent.worldToLocal(tempVec);
          tempVec.sub(this.xzOrigin.object3D.position);
          if (this.data.xzOrigin)
            tempVec.y += this.xzOrigin.object3D.position.y;
          this.el.object3D.position.add(tempVec);

          this.lastPosition.copy(hitPos);
          didHit = true;
          break;
        }
      }

      if (didHit) {
        firstTry = false;
      }

      if (!firstTry && !didHit) {
        this.el.object3D.position.copy(this.lastPosition);
        this.el.object3D.parent.worldToLocal(this.el.object3D.position);
      }
    };
  })(),
});

/*
 * navigation: staigāšana ar W A S D vai bultiņām, klikšķis uz navmesh aizved uz turieni
 * (teleport: false to izslēdz), kustība tikai pa navmesh. Vilkšana groza skatu un nekur neaizved.
 * Datorā pēc imersīvās pogas pele ir notverta un groza skatu, klikšķa pārvietošanās izslēgta.
 * Vajag simple-navmesh-constraint (tas ir augstāk šajā failā).
 * Liec uz rig elementa, kurā ir kamera:
 *
 * <a-entity navigation="navmesh: .navmesh; exclude: .nav-hole; pointable: .clickable; teleport: true">
 *   <a-entity camera look-controls position="0 1.6 0"></a-entity>
 *   <a-entity laser-controls="hand: right"></a-entity>
 * </a-entity>
 */
const MOVE_KEYS = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyA: [0, -1],
  ArrowLeft: [0, -1],
  KeyD: [0, 1],
  ArrowRight: [0, 1],
};

AFRAME.registerComponent("navigation", {
  schema: {
    navmesh: { default: ".navmesh" }, // pa kuru var iet
    exclude: { default: "" }, // caurumi navmesh
    pointable: { default: ".clickable" }, // citi objekti, uz kuriem var klikšķināt (tie aizsedz navmesh)
    head: { type: "selector", default: "[camera]" },
    hands: { type: "selectorAll", default: "[laser-controls]" },
    speed: { default: 2 }, // m/s
    glide: { default: 600 }, // ms, cik ilgi slīd uz klikšķa vietu (0 = uzreiz)
    teleportSpeed: { default: 0 }, // m/s; ja > 0, slīd ar šo ātrumu un glide neizmanto
    maxSlope: { default: 45 }, // grādi
    teleport: { default: true }, // klikšķis uz navmesh aizved uz turieni
  },

  init: function () {
    const d = this.data;
    const scene = this.el.sceneEl;
    this.mode = "normal"; // 'normal' | 'captive' (datora imersīvais režīms) | 'xr' (brilles)
    this.pressed = new Set();
    this.down = null; // kur nospieda peli / pirkstu
    this.tap = false; // vai šis spiediens vēl skaitās klikšķis
    this.touchForward = 0; // new 1 by Yara
    this.touchStart = null; // new 2 by Yara
    this.progress = 1;
    this.v = {
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
      move: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
      nm: new THREE.Matrix3(),
      quat: new THREE.Quaternion(),
      euler: new THREE.Euler(),
    };

    // Rig stāv uz grīdas, kamera tajā dod acu augstumu
    this.el.setAttribute("simple-navmesh-constraint", {
      navmesh: d.navmesh,
      exclude: d.exclude,
      height: 0,
      fall: 0.5,
    });
    const objects = [d.navmesh, d.exclude, d.pointable]
      .filter(Boolean)
      .join(", ");
    d.head.setAttribute("cursor", { rayOrigin: "mouse", fuse: false });
    d.head.setAttribute("raycaster", { objects: objects, far: 60 });
    for (const hand of d.hands || [])
      hand.setAttribute("raycaster", {
        objects: objects,
        far: 60,
        enabled: false,
      });

    // Zaļais gredzens rāda, kur nonāksi
    const ring = new THREE.RingGeometry(0.25, 0.3, 32);
    ring.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ color: "#00ff00" }),
    );
    this.ring.visible = false;
    scene.object3D.add(this.ring);

    this.onKeyDown = (e) => {
      if (
        !(e.code in MOVE_KEYS) ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)
      )
        return;
      this.pressed.add(e.code);
      e.preventDefault();
    };
    this.onKeyUp = (e) => this.pressed.delete(e.code);
    this.onBlur = () => this.pressed.clear();
    // Klikšķis ir tikai kreisā poga (vai pirksts), kas gandrīz nepakustējās; vilkšana groza skatu.
    // Kursors raida click divreiz (kamerai un trāpītajam objektam), tāpēc tap atiestata tikai
    // nākamais pointerdown, nevis click – citādi otrais click aizvestu arī pēc vilkšanas.
    this.onPointerDown = (e) => {
      this.down = [e.clientX, e.clientY];
      this.tap = e.button === 0;

      if (e.pointerType ==="touch") {
        this.touchStart = [e.clientX, e.clientY];
        this.touchForward = 0; // paragraph new 3 by Yara
      }
    };
this.onPointerMove = (e) => {
  if (
    this.tap &&
    this.down &&
    e.buttons &&
    Math.hypot(
      e.clientX - this.down[0],
      e.clientY - this.down[1]
    ) > (e.pointerType === "touch" ? 10 : 4)
  ) {
    this.tap = false;
  }

  if (this.touchStart && e.buttons) {
    const deltaY = this.touchStart[1] - e.clientY;

    if (Math.abs(deltaY) > 20) {
      this.touchForward = deltaY > 0 ? -1 : 1;
    } else {
      this.touchForward = 0;
    }
  } // whole paragraph new 4 by Yara
};

this.onPointerUp = () => {
  this.down = null;
  this.touchStart = null;
  this.touchForward = 0;
};


    this.onClick = this.onClick.bind(this);
    this.onEnterVR = () =>
      this.setMode(
        scene.xrSession
          ? "xr"
          : AFRAME.utils.device.isMobile()
            ? "normal"
            : "captive",
      );
    this.onExitVR = () => this.setMode("normal");
  },

  play: function () {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
    this.el.sceneEl.addEventListener("click", this.onClick);
    this.el.sceneEl.addEventListener("enter-vr", this.onEnterVR);
    this.el.sceneEl.addEventListener("exit-vr", this.onExitVR);
  },

  pause: function () {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    this.el.sceneEl.removeEventListener("click", this.onClick);
    this.el.sceneEl.removeEventListener("enter-vr", this.onEnterVR);
    this.el.sceneEl.removeEventListener("exit-vr", this.onExitVR);
    this.pressed.clear();
    this.ring.visible = false;
  },

  remove: function () {
    this.el.sceneEl.object3D.remove(this.ring);
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  },

  setMode: function (mode) {
    const head = this.data.head;
    const canvas = this.el.sceneEl.canvas;
    const captive = mode === "captive";
    const look = head.components["look-controls"];
    this.mode = mode;
    // Notverta pele: skats seko pelei (pēc Esc to notver ar klikšķi), klikšķis trāpa ekrāna centrā
    if (look && look.data.pointerLockEnabled !== captive) {
      head.setAttribute("look-controls", "pointerLockEnabled", captive);
      // A-Frame 1.8 look-controls pats nepamana šo maiņu (kļūda tā update), tāpēc neuzzina, ka pele
      // ir notverta, un pilnekrānā skats nekustas. Pointer lock notikumus pieslēdzam paši.
      const fn = captive ? "addEventListener" : "removeEventListener";
      document[fn]("pointerlockchange", look.onPointerLockChange);
      document[fn]("pointerlockerror", look.onPointerLockError);
      look.pointerLocked = captive && !!document.pointerLockElement;
    }
    head.setAttribute("cursor", "rayOrigin", captive ? "entity" : "mouse");
    if (captive && canvas.requestPointerLock) {
      const req = canvas.requestPointerLock();
      if (req && req.catch) req.catch(() => {}); // ja neizdodas, peli notvers nākamais klikšķis
    }
    if (!captive && document.pointerLockElement) document.exitPointerLock();
    // XR: tēmē ar rokām, nevis ar peli
    head.setAttribute("raycaster", "enabled", mode !== "xr");
    for (const hand of this.data.hands || [])
      hand.setAttribute("raycaster", "enabled", mode === "xr");
  },

  // Trāpījums, kur var nonākt: tuvākais objekts ir navmesh un pietiekami līdzens
  landing: function (hit) {
    const v = this.v;
    if (
      !hit ||
      !hit.face ||
      !hit.object.el ||
      !hit.object.el.closest(this.data.navmesh)
    )
      return null;
    v.nm.getNormalMatrix(hit.object.matrixWorld);
    v.normal.copy(hit.face.normal).applyMatrix3(v.nm).normalize();
    return THREE.MathUtils.radToDeg(v.normal.angleTo(v.up)) <=
      this.data.maxSlope
      ? hit.point
      : null;
  },

  onClick: function (e) {
    // XR rokām nav pointerdown, tāpēc tap pārbauda tikai ar peli / pirkstu
    if (
      !this.data.teleport ||
      this.mode === "captive" ||
      (this.mode === "normal" && !this.tap) ||
      !e.target.closest ||
      !e.target.closest(this.data.navmesh)
    )
      return;
    const point = this.landing(e.detail && e.detail.intersection);
    if (point) this.glideTo(point);
  },

  // Aizslīdēt uz punktu pasaulē (izmanto arī go-to)
  glideTo: function (worldPoint) {
    this.v.start.copy(this.el.object3D.position);
    this.el.object3D.parent.worldToLocal(this.v.end.copy(worldPoint));
    const ts = this.data.teleportSpeed;
    this.glideTime =
      ts > 0
        ? (1000 * this.v.start.distanceTo(this.v.end)) / ts
        : this.data.glide;
    this.progress = 0;
    // Slīdot ierobežojums ir izslēgts, citādi tas apturētu virs spraugas
    this.el.setAttribute("simple-navmesh-constraint", "enabled", false);
    this.el.emit("navigation-start");
  },

  tick: function (time, delta) {
    if (!delta) return;
    const v = this.v;

    if (this.progress < 1) {
      this.ring.visible = false;
      const t = (this.progress = Math.min(
        this.progress + delta / this.glideTime,
        1,
      ));
      this.el.object3D.position.lerpVectors(
        v.start,
        v.end,
        t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
      );
      if (t === 1) {
        this.el.setAttribute("simple-navmesh-constraint", "enabled", true);
        this.el.emit("navigation-end");
      }
      return;
    }

    // Taustiņi: ej uz to pusi, kur skatās galva (tikai horizontāli)
    let fwd = this.touchForward;
    let side = 0;
    for (const code of this.pressed) {
      fwd += MOVE_KEYS[code][0];
      side += MOVE_KEYS[code][1];
    }
    if (fwd || side) {
      this.data.head.object3D.getWorldQuaternion(v.quat);
      const yaw = v.euler.setFromQuaternion(v.quat, "YXZ").y;
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      v.move
        .set(-s * fwd + c * side, 0, -c * fwd - s * side)
        .normalize()
        .multiplyScalar((this.data.speed * Math.min(delta, 100)) / 1000);
      this.el.object3D.position.add(v.move);
    }

    // Gredzens tur, kur aizvedīs klikšķis (vilkšanas laikā nerāda, jo tā nekur neaizved)
    let point = null;
    if (
      this.data.teleport &&
      this.mode !== "captive" &&
      !(this.down && !this.tap)
    ) {
      const pointers =
        this.mode === "xr" ? this.data.hands || [] : [this.data.head];
      for (const p of pointers) {
        const rc = p.components.raycaster;
        if (
          rc &&
          rc.data.enabled &&
          (point = this.landing(rc.intersections[0]))
        )
          break;
      }
    }
    this.ring.visible = !!point;
    if (point) this.ring.position.set(point.x, point.y + 0.02, point.z);
  },
});

/*
 * hover-highlight
 * Grows an object a little while the pointer is on it, so people can see it is clickable.
 * The entity needs class="clickable" (or whatever the cursor's raycaster "objects" lists).
 */
AFRAME.registerComponent("hover-highlight", {
  schema: {
    scale: { default: 1.15 },
  },

  init: function () {
    this.baseScale = new THREE.Vector3();
    this.hovered = false;
    this.onEnter = () => {
      if (this.hovered) return;
      this.hovered = true;
      this.baseScale.copy(this.el.object3D.scale);
      this.el.object3D.scale.multiplyScalar(this.data.scale);
    };
    this.onLeave = () => {
      if (!this.hovered) return;
      this.hovered = false;
      this.el.object3D.scale.copy(this.baseScale);
    };
    this.el.addEventListener("mouseenter", this.onEnter);
    this.el.addEventListener("mouseleave", this.onLeave);
  },

  remove: function () {
    this.el.removeEventListener("mouseenter", this.onEnter);
    this.el.removeEventListener("mouseleave", this.onLeave);
  },
});

/*
 * unlock-navmesh
 * Clicking this entity turns another entity into navmesh, so a new area becomes walkable.
 * This is how ImGame opens each room: it adds the "collision" class to the next room's navmesh
 * when the story allows it.
 *
 *   target: the entity to make walkable
 *   cls:    the navmesh class (the same one simple-navmesh-constraint and the cursor use)
 */
AFRAME.registerComponent("unlock-navmesh", {
  schema: {
    target: { type: "selector" },
    cls: { default: "navmesh" },
  },

  init: function () {
    this.onClick = () => {
      const target = this.data.target;
      if (!target || target.classList.contains(this.data.cls)) return;

      target.classList.add(this.data.cls);
      // Show it as solid now that you can walk on it
      if (target.getAttribute("material")) {
        target.setAttribute("material", { opacity: 1, transparent: false });
      }
      // The cursor's raycaster notices the class change by itself, but the navmesh constraint
      // only rescans when entities are added or removed, so tell it to look again.
      for (const el of this.el.sceneEl.querySelectorAll(
        "[simple-navmesh-constraint]",
      )) {
        el.components["simple-navmesh-constraint"].entitiesChanged = true;
      }
      this.el.emit("navmesh-unlocked", { target: target });
    };
    this.el.addEventListener("click", this.onClick);
  },

  remove: function () {
    this.el.removeEventListener("click", this.onClick);
  },
});

/*
 * go-to
 * Clicking this entity glides the player to a fixed spot, like ImGame's viewpoint markers.
 * Uses the navigation component on the rig, so pick a spot that is on the navmesh.
 */
AFRAME.registerComponent("go-to", {
  schema: {
    position: { type: "vec3" },
    rig: { type: "selector", default: "#rig" },
  },

  init: function () {
    this.onClick = () => {
      const nav = this.data.rig && this.data.rig.components.navigation;
      const p = this.data.position;
      if (nav) nav.glideTo(new THREE.Vector3(p.x, p.y, p.z));
    };
    this.el.addEventListener("click", this.onClick);
  },

  remove: function () {
    this.el.removeEventListener("click", this.onClick);
  },
});

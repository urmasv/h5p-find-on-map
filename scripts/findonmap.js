/**
 * H5P.FindOnMap 1.1
 *
 * Content is organized as a list of tasks. Each task has its own
 * instruction, a single object type (point/line/polygon) and one or more
 * objects of that type which the learner has to find by clicking.
 * Implements the H5P question type contract on H5P.EventDispatcher.
 */
H5P.FindOnMap = (function ($, EventDispatcher) {
  'use strict';

  var VB = 1000; // SVG viewBox width

  // Translate for the per-object label position: c(entre) + 8 compass points.
  function labelTransform(pos) {
    var g = '0.55em';
    switch (pos) {
      case 'n':  return 'translate(-50%,-100%) translateY(-' + g + ')';
      case 's':  return 'translate(-50%,0) translateY(' + g + ')';
      case 'e':  return 'translate(0,-50%) translateX(' + g + ')';
      case 'w':  return 'translate(-100%,-50%) translateX(-' + g + ')';
      case 'ne': return 'translate(0,-100%) translate(' + g + ',-' + g + ')';
      case 'nw': return 'translate(-100%,-100%) translate(-' + g + ',-' + g + ')';
      case 'se': return 'translate(0,0) translate(' + g + ',' + g + ')';
      case 'sw': return 'translate(-100%,0) translate(-' + g + ',' + g + ')';
      default:   return 'translate(-50%,-50%)';
    }
  }

  // ---------------------------------------------------------------- helpers

  function extend(target, source) {
    for (var key in source) {
      if (!source.hasOwnProperty(key)) {
        continue;
      }
      if (typeof source[key] === 'object' && source[key] !== null &&
          !Array.isArray(source[key])) {
        if (typeof target[key] !== 'object' || target[key] === null ||
            Array.isArray(target[key])) {
          target[key] = {};
        }
        extend(target[key], source[key]);
      }
      else if (source[key] !== undefined) {
        target[key] = source[key];
      }
    }
    return target;
  }

  function decodeName(b64) {
    try {
      return decodeURIComponent(escape(atob(b64 || '')));
    }
    catch (e) {
      return b64 || '';
    }
  }

  // Object names may contain simple HTML (e.g. H<sub>2</sub>O, x<sup>2</sup>).
  // In HTML contexts we render it as-is; for SVG <text> labels we convert
  // <sub>/<sup> to Unicode and drop any remaining tags.
  var SUB_MAP = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅',
    '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌',
    '(': '₍', ')': '₎', 'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ', 'h': 'ₕ',
    'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'p': 'ₚ', 's': 'ₛ', 't': 'ₜ' };
  var SUP_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵',
    '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼',
    '(': '⁽', ')': '⁾', 'n': 'ⁿ', 'i': 'ⁱ' };
  function stripTags(s) {
    var d = document.createElement('div');
    d.innerHTML = s || '';
    return d.textContent || '';
  }
  function mapChars(s, map) {
    return String(s).replace(/[\s\S]/g, function (c) {
      return map[c] || map[c.toLowerCase()] || c;
    });
  }
  function nameToSvgText(html) {
    if (!html) {
      return '';
    }
    var s = String(html)
      .replace(/<sub>([\s\S]*?)<\/sub>/gi, function (m, inner) {
        return mapChars(stripTags(inner), SUB_MAP);
      })
      .replace(/<sup>([\s\S]*?)<\/sup>/gi, function (m, inner) {
        return mapChars(stripTags(inner), SUP_MAP);
      });
    return stripTags(s);
  }

  function parseShapes(str) {
    var shapes = [];
    (str || '').split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) {
        return;
      }
      var parts = line.split('|');
      if (parts.length < 3) {
        return;
      }
      var points = parts[2].split(';').map(function (p) {
        return p.split(',').map(Number);
      }).filter(function (p) {
        return p.length === 2 && isFinite(p[0]) && isFinite(p[1]);
      });
      if (points.length === 0) {
        return;
      }
      var shape = { type: parts[0], name: decodeName(parts[1]), points: points };
      if (parts[3] !== undefined && parts[3] !== '') {
        if (/^[0-9.]+$/.test(parts[3])) {
          // Legacy format: a plain number is the point size.
          var size = parseFloat(parts[3]);
          if (isFinite(size)) {
            shape.size = Math.min(80, Math.max(4, size));
          }
        }
        else {
          // Style segment: comma-separated key:value pairs.
          parts[3].split(',').forEach(function (pair) {
            var kv = pair.split(':');
            if (kv.length !== 2) {
              return;
            }
            var v = kv[1];
            if (kv[0] === 'r' && isFinite(parseFloat(v))) {
              shape.size = Math.min(80, Math.max(4, parseFloat(v)));
            }
            else if (kv[0] === 'w' && isFinite(parseFloat(v))) {
              shape.width = Math.min(20, Math.max(0.5, parseFloat(v)));
            }
            else if (kv[0] === 'o' && isFinite(parseFloat(v))) {
              shape.opacity = Math.min(100, Math.max(0, parseFloat(v))) / 100;
            }
            else if (kv[0] === 'so' && isFinite(parseFloat(v))) {
              shape.strokeOpacity = Math.min(100, Math.max(0, parseFloat(v))) / 100;
            }
            else if (kv[0] === 'h') {
              shape.hidden = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'nn') {
              shape.noName = (v === '1' || v === 'true');
            }
            else if (kv[0] === 'md') {
              shape.mandatory = !(v === '0' || v === 'false');
            }
            else if (kv[0] === 'lp') {
              shape.labelPos = v;
            }
            else if ((kv[0] === 's' || kv[0] === 'f') &&
                /^[0-9a-fA-F]{6}$/.test(v)) {
              shape[kv[0] === 's' ? 'stroke' : 'fill'] = '#' + v;
            }
          });
        }
      }
      shapes.push(shape);
    });
    return shapes;
  }

  // --- geometry, in aspect-corrected normalized space (units of image width)

  function corr(p, aspect) {
    return { x: p[0], y: p[1] * aspect };
  }

  function dist(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function distToSegment(p, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len2 = dx * dx + dy * dy;
    if (len2 === 0) {
      return dist(p, a);
    }
    var t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
  }

  function distToPolyline(p, pts, close) {
    var min = Infinity;
    var n = pts.length;
    var last = close ? n : n - 1;
    for (var i = 0; i < last; i++) {
      var d = distToSegment(p, pts[i], pts[(i + 1) % n]);
      if (d < min) {
        min = d;
      }
    }
    return min;
  }

  function pointInPolygon(p, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var intersects = ((pts[i].y > p.y) !== (pts[j].y > p.y)) &&
        (p.x < (pts[j].x - pts[i].x) * (p.y - pts[i].y) /
          (pts[j].y - pts[i].y) + pts[i].x);
      if (intersects) {
        inside = !inside;
      }
    }
    return inside;
  }

  function hitShape(shape, clickPos, aspect, tolerance) {
    var p = corr(clickPos, aspect);
    var pts = shape.points.map(function (q) {
      return corr(q, aspect);
    });
    if (shape.type === 'point') {
      // Forgiveness = at least the point's own radius (author-set size).
      return dist(p, pts[0]) <= Math.max(tolerance, (shape.size || 12) / 1000);
    }
    if (shape.type === 'line') {
      // Forgiveness corridor half-width = at least half the author-set width.
      var lineHalf = (shape.width || 3) / 200;
      return distToPolyline(p, pts, false) <= Math.max(tolerance, lineHalf);
    }
    return pointInPolygon(p, pts) ||
      distToPolyline(p, pts, true) <= tolerance / 2;
  }

  function centroid(points) {
    var x = 0;
    var y = 0;
    points.forEach(function (p) {
      x += p[0];
      y += p[1];
    });
    return [x / points.length, y / points.length];
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) {
      el.setAttribute(k, attrs[k]);
    }
    return el;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XHTML_NS = 'http://www.w3.org/1999/xhtml';

  // A map label as an HTML element inside a <foreignObject>, so the name can
  // contain HTML and LaTeX (\(x^3\)) and be rendered by H5P.MathDisplay/MathJax
  // exactly like instructions are. Positioned in viewBox units.
  function htmlLabelEl(cx, cy, name, cls, above) {
    var W = 460, H = 60;
    var fo = document.createElementNS(SVG_NS, 'foreignObject');
    fo.setAttribute('x', cx - W / 2);
    fo.setAttribute('y', (above ? cy - 14 : cy) - H / 2);
    fo.setAttribute('width', W);
    fo.setAttribute('height', H);
    fo.setAttribute('class', cls + '-wrap');
    fo.style.overflow = 'visible';
    fo.style.pointerEvents = 'none';
    var div = document.createElementNS(XHTML_NS, 'div');
    div.setAttribute('class', cls);
    div.innerHTML = name || '';
    fo.appendChild(div);
    return fo;
  }

  /** Apply the author's custom style to a rendered SVG element. */
  function applyStyle(el, shape) {
    if (!shape) {
      return;
    }
    var css = '';
    if (shape.stroke) {
      css += 'stroke:' + shape.stroke + ';';
    }
    if (shape.strokeOpacity !== undefined) {
      css += 'stroke-opacity:' + shape.strokeOpacity + ';';
    }
    if (shape.width && shape.type === 'line') {
      css += 'stroke-width:' + shape.width + ';';
    }
    if (shape.type !== 'line') {
      if (shape.fill) {
        css += 'fill:' + shape.fill + ';';
      }
      if (shape.opacity !== undefined) {
        css += 'fill-opacity:' + shape.opacity + ';';
      }
      else if (shape.type === 'polygon' && shape.fill) {
        css += 'fill-opacity:0.3;';
      }
    }
    if (css) {
      el.setAttribute('style', css);
    }
  }

  // ------------------------------------------------------------ constructor

  function FindOnMap(params, contentId, extras) {
    var self = this;
    EventDispatcher.call(self);

    self.contentId = contentId;
    self.extras = extras || {};

    self.params = extend({
      taskDescription: '',
      tasks: [],
      behaviour: {
        navigation: 'free',
        tolerance: 3,
        attemptsPerTask: 0,
        penalty: 0,
        showShapeOnCorrect: true,
        enableRetry: true,
        enableSolutionsButton: true
      },
      l10n: {
        taskLabel: 'Task @num',
        taskProgress: 'Found in this task: @found of @total',
        progress: 'Found @found of @total',
        skip: 'Skip task',
        retry: 'Retry',
        showSolution: 'Show solution',
        result: 'You got @score out of @total points.',
        correct: 'Correct!',
        wrong: 'Not there, try again.',
        outOfAttempts: 'Out of attempts for this task.',
        noObjects: 'No tasks have been defined.'
      }
    }, params || {});

    // Parse tasks; keep only shapes matching each task's declared type.
    self.allowMandatory = self.params.behaviour.allowMandatory === true;

    self.tasks = (Array.isArray(self.params.tasks) ? self.params.tasks : [])
      .map(function (t) {
        t = t || {};
        var type = t.objectType || 'point';
        return {
          instruction: t.instruction || '',
          appendObjectList: !!t.appendObjectList,
          type: type,
          singleObject: !!(self.params.behaviour.partsAsOne && t.singleObject),
          shapes: parseShapes(t.objects).filter(function (s) {
            return s.type === type && !s.hidden;
          })
        };
      })
      .filter(function (t) {
        return t.shapes.length > 0;
      });

    self.totalObjects = self.tasks.reduce(function (sum, t) {
      return sum + t.shapes.length;
    }, 0);

    self.aspect = 0.75;
    self.initState();

    // Restore a previous session if it matches the current structure.
    var prev = self.extras.previousState;
    if (prev && Array.isArray(prev.status) &&
        prev.status.length === self.tasks.length &&
        prev.status.every(function (s, i) {
          return Array.isArray(s) && s.length === self.tasks[i].shapes.length;
        })) {
      self.status = prev.status.map(function (s) {
        return s.slice();
      });
      self.taskWrong = (prev.taskWrong || self.taskWrong).slice();
      self.wrongTotal = prev.wrongTotal || 0;
      self.current = (prev.current !== undefined) ? prev.current : self.current;
      self.checkedTasks = Array.isArray(prev.checkedTasks) ? prev.checkedTasks.slice() : self.tasks.map(function () { return false; });
    }
  }

  FindOnMap.prototype = Object.create(EventDispatcher.prototype);
  FindOnMap.prototype.constructor = FindOnMap;

  FindOnMap.prototype.initState = function () {
    var self = this;
    self.status = self.tasks.map(function (t) {
      return t.shapes.map(function () {
        return 'pending'; // pending | found | failed
      });
    });
    self.taskWrong = self.tasks.map(function () {
      return 0;
    });
    self.wrongTotal = 0;
    self.current = 0;
    self.checkedTasks = self.tasks.map(function () { return false; });
    self.solutionsShown = false;
  };

  // --- Per-task checking helpers ------------------------------------------
  FindOnMap.prototype.perTask = function () {
    return this.params.behaviour.checkMode === 'perTask';
  };
  FindOnMap.prototype.taskChecked = function (ti) {
    return !!(this.checkedTasks && this.checkedTasks[ti]);
  };
  FindOnMap.prototype.anyChecked = function () {
    return (this.checkedTasks || []).some(Boolean);
  };
  FindOnMap.prototype.allChecked = function () {
    var self = this;
    return self.tasks.length > 0 && self.tasks.every(function (t, i) {
      return self.taskChecked(i);
    });
  };
  // A task counts as answered once at least one object has been found.
  FindOnMap.prototype.taskAnswered = function (ti) {
    return (this.status[ti] || []).some(function (s) { return s === 'found'; });
  };
  FindOnMap.prototype.canCheckNow = function () {
    var self = this;
    if (self.perTask()) {
      return self.current >= 0 && self.taskAnswered(self.current);
    }
    return self.tasks.length > 0 && self.tasks.every(function (t, i) {
      return self.taskAnswered(i) || self.taskResolved(i);
    });
  };

  FindOnMap.prototype.taskResolved = function (ti) {
    return this.status[ti].every(function (s) {
      return s !== 'pending';
    });
  };

  // ----------------------------------------------------------------- attach

  FindOnMap.prototype.attach = function ($container) {
    var self = this;
    self.$container = $container;
    $container.addClass('h5p-findonmap');
    $container.html('');

    var root = document.createElement('div');
    root.className = 'fom-root';
    $container[0].appendChild(root);
    self.root = root;

    if (self.params.taskDescription) {
      var desc = document.createElement('div');
      desc.className = 'fom-description';
      desc.innerHTML = self.params.taskDescription;
      root.appendChild(desc);
    }

    if (self.tasks.length === 0 || !self.params.background ||
        !self.params.background.path) {
      var msg = document.createElement('div');
      msg.className = 'fom-empty';
      msg.textContent = self.params.l10n.noObjects;
      root.appendChild(msg);
      return;
    }

    // Task chips (used in both modes: navigation in free, status in sequential)
    self.chipsEl = document.createElement('div');
    self.chipsEl.className = 'fom-chips';
    self.tabsEl = document.createElement('div');
    self.tabsEl.className = 'fom-tabs';
    self.chipsEl.appendChild(self.tabsEl);
    self.taskActionsEl = document.createElement('div');
    self.taskActionsEl.className = 'fom-task-actions';
    self.chipsEl.appendChild(self.taskActionsEl);
    root.appendChild(self.chipsEl);

    // Skip button at the end of the row, outside the tab underline.
    // "Skip task" ("Jäta ülesanne vahele") removed from the player view per
    // author request. Kept as a detached element so refresh()'s display toggle
    // stays a harmless no-op.
    self.skipBtn = document.createElement('button');
    self.skipBtn.type = 'button';
    self.skipBtn.style.display = 'none';

    // Current task instruction; also hosts the final result + end actions.
    self.promptEl = document.createElement('div');
    self.promptEl.className = 'fom-prompt';
    self.promptEl.setAttribute('aria-live', 'polite');
    self.promptText = document.createElement('div');
    self.promptText.className = 'fom-prompt-text';
    self.promptEl.appendChild(self.promptText);
    self.resultEl = document.createElement('div');
    self.resultEl.className = 'fom-result';
    self.promptEl.appendChild(self.resultEl);
    self.endActionsEl = document.createElement('div');
    self.endActionsEl.className = 'fom-end-actions';
    self.promptEl.appendChild(self.endActionsEl);
    root.appendChild(self.promptEl);

    self.taskProgressEl = document.createElement('div');
    self.taskProgressEl.className = 'fom-task-progress';
    // Progress text intentionally not shown to the learner.

    // Map
    var wrap = document.createElement('div');
    wrap.className = 'fom-map';
    root.appendChild(wrap);
    self.mapWrap = wrap;

    // Inner holds the image + overlay at natural size; the outer wrap controls
    // width and (optionally) vertical scrolling, keeping the SVG aligned.
    var inner = document.createElement('div');
    inner.className = 'fom-map-inner';
    wrap.appendChild(inner);
    self.mapInner = inner;
    self.applyImageDisplay();

    var img = document.createElement('img');
    img.className = 'fom-image';
    img.alt = '';
    img.src = H5P.getPath(self.params.background.path, self.contentId);
    inner.appendChild(img);

    var buildOverlay = function () {
      self.svg = svgEl('svg', {
        'class': 'fom-svg',
        viewBox: '0 0 ' + VB + ' ' + Math.round(VB * self.aspect),
        preserveAspectRatio: 'none'
      });
      inner.appendChild(self.svg);
      // HTML label layer over the map (siblings the SVG). Names render as real
      // HTML here, so H5P.MathDisplay/MathJax typesets LaTeX exactly like in
      // the instructions — which is impossible inside SVG <text>.
      self.labelLayer = document.createElement('div');
      self.labelLayer.className = 'fom-label-layer';
      inner.appendChild(self.labelLayer);
      self.svg.addEventListener('click', function (evt) {
        self.onMapClick(evt);
      });
      self.refresh();
      self.trigger('resize');
    };

    self.progressEl = document.createElement('span');
    self.progressEl.className = 'fom-progress';
    // Overall progress text intentionally not shown to the learner.

    self.feedbackEl = document.createElement('span');
    self.feedbackEl.className = 'fom-feedback';
    self.feedbackEl.setAttribute('aria-live', 'assertive');
    // Click feedback is shown at the cursor (flashFeedbackAt), not here.

    // Buttons created detached; end actions placed into the instruction panel.
    self.buttonsEl = document.createElement('div');
    self.buttonsEl.className = 'fom-buttons';

    self.checkBtn = self.makeButton(self.params.l10n.check || 'Kontrolli', 'primary', function () {
      self.check();
    });
    self.solutionBtn = self.makeButton(self.params.l10n.showSolution, 'primary', function () {
      self.showSolutions();
    });
    self.viewAnswerBtn = self.makeButton(
      self.params.l10n.viewAnswer || 'Minu vastus', 'primary', function () {
        self.solutionsShown = false;
        self.refresh();
      });
    self.retryBtn = self.makeButton(self.params.l10n.retry, 'primary', function () {
      self.resetTask();
    });

    self.taskActionsEl.appendChild(self.checkBtn);
    self.endActionsEl.appendChild(self.solutionBtn);
    self.endActionsEl.appendChild(self.viewAnswerBtn);
    self.endActionsEl.appendChild(self.retryBtn);

    // Build the overlay only after every element refresh() touches exists.
    // The image is the only element giving the content its height. Reserve
    // the correct aspect ratio BEFORE the pixels load (width/height
    // attributes + CSS width:100% make the browser compute it), otherwise
    // the iframe embed measures ~0 height and collapses (seen in Lumi).
    if (self.params.background.width && self.params.background.height) {
      self.aspect = self.params.background.height / self.params.background.width;
      img.setAttribute('width', self.params.background.width);
      img.setAttribute('height', self.params.background.height);
      buildOverlay();
    }
    else {
      img.addEventListener('load', function () {
        self.aspect = img.naturalHeight / img.naturalWidth;
        buildOverlay();
      });
    }

    // Re-measure the iframe once the actual pixels have arrived.
    img.addEventListener('load', function () {
      self.trigger('resize');
    });

    if (self.taskChecked(self.current)) {
      self.check(true);
    }
  };

  FindOnMap.prototype.makeButton = function (label, kind, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fom-button fom-button-' + (kind || 'primary');
    btn.textContent = label;
    btn.style.display = 'none';
    btn.addEventListener('click', onClick);
    this.buttonsEl.appendChild(btn);
    return btn;
  };

  // ------------------------------------------------------------ interaction

  FindOnMap.prototype.onMapClick = function (evt) {
    var self = this;
    if (self.taskChecked(self.current)) {
      return;
    }

    var rect = self.svg.getBoundingClientRect();
    var pos = [
      (evt.clientX - rect.left) / rect.width,
      (evt.clientY - rect.top) / rect.height
    ];

    var ti = self.current;
    if (ti < 0 || self.taskResolved(ti)) {
      return;
    }

    var task = self.tasks[ti];
    var tolerance = self.params.behaviour.tolerance / 100;

    // Check the click against every still-pending object of the task.
    var hitIndex = -1;
    for (var i = 0; i < task.shapes.length; i++) {
      if (self.status[ti][i] === 'pending' &&
          hitShape(task.shapes[i], pos, self.aspect, tolerance)) {
        hitIndex = i;
        break;
      }
    }

    if (hitIndex >= 0) {
      self.status[ti][hitIndex] = 'found';
      self.flashFeedbackAt(pos, self.params.l10n.correct, 'correct');
      self.refresh();
    }
    else {
      self.taskWrong[ti]++;
      self.wrongTotal++;
      self.drawMiss(pos);
      var max = self.params.behaviour.attemptsPerTask;
      if (max > 0 && self.taskWrong[ti] >= max) {
        self.status[ti] = self.status[ti].map(function (s) {
          return s === 'pending' ? 'failed' : s;
        });
        self.flashFeedbackAt(pos, self.params.l10n.outOfAttempts, 'wrong');
        // Exhausting the allowed clicks counts as pressing "Check" for this
        // task, so the post-check steps run and the game never dead-ends.
        if (self.perTask()) {
          self.check();
        }
        else {
          self.refresh();
        }
      }
      else {
        self.flashFeedbackAt(pos, self.params.l10n.wrong, 'wrong');
        self.refresh();
      }
    }

    self.triggerXAPI('interacted');
  };

  FindOnMap.prototype.advanceTask = function () {
    var self = this;
    var anyPending = false;
    var nextSeq = -1;
    for (var i = 0; i < self.tasks.length; i++) {
      if (!self.taskResolved(i)) {
        anyPending = true;
        if (nextSeq === -1) {
          nextSeq = i;
        }
      }
    }
    if (!anyPending) {
      self.check();
      return;
    }
    // Fixed: jump to the next unresolved task. Free: keep going forward from
    // the current one, but the learner may also pick any chip.
    self.current = nextSeq;
    self.refresh();
  };

  FindOnMap.prototype.skipCurrent = function () {
    var self = this;
    var ti = self.current;
    if (ti >= 0 && !self.taskResolved(ti)) {
      self.status[ti] = self.status[ti].map(function (s) {
        return s === 'pending' ? 'failed' : s;
      });
      self.advanceTask();
    }
  };

  // ------------------------------------------------------------- rendering

  FindOnMap.prototype.toVB = function (p) {
    return [p[0] * VB, p[1] * VB * this.aspect];
  };

  FindOnMap.prototype.drawLabelOnly = function (shape) {
    if (shape.noName) {
      return;
    }
    this.addLabel(centroid(shape.points), shape.name, shape, false);
  };

  // Place an HTML label in the overlay layer at a normalized (0..1) position.
  FindOnMap.prototype.addLabel = function (pos, name, shape, aboveDefault) {
    if (!this.labelLayer) {
      return;
    }
    var lp = shape && shape.labelPos;
    var boxed = this.params.behaviour.labelStyle === 'box';
    var div = document.createElement('div');
    var cls = 'fom-label';
    if (boxed) { cls += ' fom-label-box'; }
    else if (!lp && aboveDefault) { cls += ' fom-label-above'; }
    div.className = cls;
    div.style.left = (pos[0] * 100) + '%';
    div.style.top = (pos[1] * 100) + '%';
    // Only override position when the author actually chose it, so existing
    // content renders exactly as before.
    if (lp) {
      div.style.transform = labelTransform(lp);
    }
    else if (boxed) {
      div.style.transform = labelTransform(aboveDefault ? 'n' : 'c');
    }
    div.innerHTML = name || '';
    this.labelLayer.appendChild(div);
  };

  FindOnMap.prototype.drawShape = function (shape, cls, withLabel) {
    var self = this;
    var pts = shape.points.map(function (p) {
      return self.toVB(p);
    });
    var el;
    if (shape.type === 'point') {
      el = svgEl('circle', {
        cx: pts[0][0], cy: pts[0][1], r: shape.size || 12,
        'class': 'fom-shape ' + cls,
        'vector-effect': 'non-scaling-stroke'
      });
    }
    else {
      var str = pts.map(function (p) {
        return p[0] + ',' + p[1];
      }).join(' ');
      el = svgEl(shape.type === 'polygon' ? 'polygon' : 'polyline', {
        points: str, 'class': 'fom-shape ' + cls,
        'vector-effect': 'non-scaling-stroke'
      });
    }
    applyStyle(el, shape);
    self.svg.appendChild(el);

    if (withLabel && !shape.noName) {
      self.addLabel(centroid(shape.points), shape.name, shape, true);
    }
  };

  FindOnMap.prototype.drawMiss = function (pos) {
    var self = this;
    var p = self.toVB(pos);
    var g = svgEl('g', { 'class': 'fom-miss' });
    g.appendChild(svgEl('line', {
      x1: p[0] - 11, y1: p[1] - 11, x2: p[0] + 11, y2: p[1] + 11,
      'vector-effect': 'non-scaling-stroke'
    }));
    g.appendChild(svgEl('line', {
      x1: p[0] - 11, y1: p[1] + 11, x2: p[0] + 11, y2: p[1] - 11,
      'vector-effect': 'non-scaling-stroke'
    }));
    self.svg.appendChild(g);
    setTimeout(function () {
      if (g.parentNode) {
        g.parentNode.removeChild(g);
      }
    }, 900);
  };

  FindOnMap.prototype.applyImageDisplay = function () {
    var self = this;
    var wrap = self.mapWrap;
    if (!wrap) {
      return;
    }
    var d = self.params.imageDisplay || {};
    // Width
    wrap.style.width = '';
    wrap.style.maxWidth = '';
    wrap.style.margin = '';
    if (d.widthMode === 'percent') {
      wrap.style.width = Math.min(100, Math.max(10, d.widthPercent || 60)) + '%';
      wrap.style.margin = '0 auto';
    }
    else if (d.widthMode === 'pixels') {
      wrap.style.width = Math.max(100, d.widthPixels || 800) + 'px';
      wrap.style.maxWidth = '100%';
      wrap.style.margin = '0 auto';
    }
    // Vertical scroller
    wrap.style.maxHeight = '';
    wrap.style.overflowY = '';
    if (d.verticalScroll) {
      wrap.style.maxHeight = Math.max(100, d.scrollHeight || 500) + 'px';
      wrap.style.overflowY = 'auto';
    }
  };

  // Build the instruction, optionally auto-appending the names of the task's
  // included (non-hidden) objects, comma-separated.
  FindOnMap.prototype.renderInstruction = function (el, task) {
    el.innerHTML = task.instruction || '';
    if (task.appendObjectList) {
      var names = task.shapes.map(function (s) {
        return s.name;
      }).filter(function (n) {
        return n;
      }).join(', ');
      if (names) {
        var target = el.lastElementChild || el;
        var span = document.createElement('span');
        span.className = 'fom-objlist';
        span.innerHTML = names;
        target.appendChild(span);
      }
    }
  };

  FindOnMap.prototype.refresh = function () {
    var self = this;
    if (!self.svg) {
      return;
    }
    self.svg.innerHTML = '';
    if (self.labelLayer) {
      self.labelLayer.innerHTML = '';
    }

    self.tasks.forEach(function (task, ti) {
      // Per-task checking (and "separate" results) show one task at a time.
      if ((self.perTask() ||
           self.params.behaviour.resultsDisplay === 'separate') &&
          ti !== self.current) {
        return;
      }
      // Solution is revealed only for a task that has actually been checked.
      var showSol = self.solutionsShown && self.taskChecked(ti);
      task.shapes.forEach(function (shape, oi) {
        if (showSol) {
          var mode = self.params.behaviour.solutionShows || 'both';
          var cls = self.status[ti][oi] === 'found' ? 'fom-correct' : 'fom-solution';
          if (mode === 'names') {
            self.drawLabelOnly(shape);
          }
          else {
            self.drawShape(shape, cls, mode !== 'objects');
          }
        }
        else if (self.status[ti][oi] === 'found' &&
                 self.params.behaviour.showShapeOnCorrect) {
          self.drawShape(shape, 'fom-correct', true);
        }
      });
    });

    // Prompt: instruction of the active task (panel also holds result + actions)
    var playing = self.perTask()
      ? (self.current >= 0 && !self.taskChecked(self.current))
      : !self.anyChecked();
    if (playing && self.current >= 0) {
      var task = self.tasks[self.current];
      self.renderInstruction(self.promptText, task);
      var found = self.status[self.current].filter(function (s) {
        return s === 'found';
      }).length;
      self.taskProgressEl.textContent = (self.params.l10n.taskProgress || '')
        .replace('@found', found)
        .replace('@total', task.shapes.length);
    }
    else {
      self.promptText.innerHTML = '';
      self.taskProgressEl.textContent = '';
    }

    self.renderChips();

    // Overall progress
    var foundTotal = 0;
    self.status.forEach(function (taskStatus) {
      taskStatus.forEach(function (s) {
        if (s === 'found') {
          foundTotal++;
        }
      });
    });
    self.progressEl.textContent = (self.params.l10n.progress || '')
      .replace('@found', foundTotal)
      .replace('@total', self.totalObjects);

    // Buttons
    var canCheck = self.perTask()
      ? (!self.taskChecked(self.current) && self.canCheckNow())
      : (!self.anyChecked() && self.canCheckNow());
    self.checkBtn.style.display = canCheck ? '' : 'none';
    self.solutionBtn.style.display =
      ((self.perTask() ? self.taskChecked(self.current) : self.anyChecked()) &&
       !self.solutionsShown &&
       self.params.behaviour.enableSolutionsButton) ? '' : 'none';
    self.viewAnswerBtn.style.display =
      (self.solutionsShown &&
       (self.perTask() ? self.taskChecked(self.current) : true))
        ? '' : 'none';
    self.retryBtn.style.display =
      (self.allChecked() && self.params.behaviour.enableRetry) ? '' : 'none';
    // End-actions area appears once the current task's results are shown; the
    // score line only once every task is checked.
    self.endActionsEl.style.display =
      ((self.perTask() ? self.taskChecked(self.current) : self.anyChecked()) ||
       self.solutionsShown) ? '' : 'none';
    self.resultEl.style.display = self.allChecked() ? '' : 'none';

    // Map cursor: author-chosen while answering; locked (no interaction) once
    // results are shown, so objects can no longer be selected/dragged out.
    if (self.svg) {
      var locked = self.taskChecked(self.current);
      self.svg.style.cursor = locked ? 'default'
        : (self.params.behaviour.mapCursor === 'crosshair' ? 'crosshair' : 'default');
      self.svg.style.pointerEvents = locked ? 'none' : '';
    }

    // Render any HTML/LaTeX in the just-rebuilt labels and instruction.
    self.typesetMath();

    // Re-measure so the host iframe grows to fit the current content and no
    // buttons get clipped at the bottom after interactions.
    self.trigger('resize');
  };

  /**
   * Ask H5P.MathDisplay / MathJax to typeset the formulas in this content,
   * so object names containing LaTeX (e.g. \(x^3\)) render on the map labels
   * and in instructions just like the rest of the H5P content.
   */
    FindOnMap.prototype.typesetMath = function () {
    var self = this;
    var root = self.root || self.mapWrap;
    if (!root) { return; }
    // H5P.MathDisplay loeb event.data.$target (jQuery), seega EI tohi saata
    // "elements". Saadame kanoonilise domChanged'i nii instantsil (bubbles/
    // external) kui ka otse välisdispetšeril — see katab nii Moodle'i kui ka
    // Lumi MathDisplay seadistused. Moodle'il on lisaks elav MutationObserver,
    // Lumi tugineb just sellele sündmusele, seepärast vorming peab olema õige.
    var data = {
      '$target': (window.H5P && H5P.jQuery) ? H5P.jQuery(root) : null,
      library: 'H5P.FindOnMap', key: 'newDom'
    };
    try {
      if (typeof self.trigger === 'function') {
        self.trigger('domChanged', data, { bubbles: true, external: true });
      }
    }
    catch (e) { /* ignore */ }
    try {
      if (window.H5P && H5P.externalDispatcher) {
        H5P.externalDispatcher.trigger('domChanged', data);
      }
    }
    catch (e) { /* ignore */ }
    // Otsene MathJax varuvariant (v3, siis v2).
    try {
      if (window.MathJax) {
        if (typeof window.MathJax.typesetPromise === 'function') {
          window.MathJax.typesetPromise([root]);
        }
        else if (window.MathJax.Hub && window.MathJax.Hub.Queue) {
          window.MathJax.Hub.Queue(['Typeset', window.MathJax.Hub, root]);
        }
      }
    }
    catch (e) { /* MathDisplay observer will catch it otherwise */ }
  };

  FindOnMap.prototype.renderChips = function () {
    var self = this;
    self.tabsEl.innerHTML = '';

    self.tasks.forEach(function (task, ti) {
      var found = self.status[ti].filter(function (s) {
        return s === 'found';
      }).length;
      var failed = self.status[ti].filter(function (s) {
        return s === 'failed';
      }).length;
      var resolved = self.taskResolved(ti);

      var chip = document.createElement('button');
      chip.type = 'button';
      var cls = 'fom-chip';
      var sepA = self.params.behaviour.resultsDisplay === 'separate';
      var answeringA = !self.taskChecked(self.current);
      if (ti === self.current && (sepA || answeringA || self.perTask())) {
        cls += ' fom-chip-active';
      }
      chip.className = cls;

      // Task number in a circle.
      var num = document.createElement('span');
      num.className = 'fom-chip-num';
      num.textContent = ti + 1;
      chip.appendChild(num);

      if (resolved) {
        // Per-task partial result, object-based (a missed optional object is not
        // shown as wrong, since it carries no penalty).
        var objs = self.objectResults()[ti];
        var correct = objs.filter(function (o) { return o.correct; }).length;
        var wrong = objs.filter(function (o) {
          return o.inMax && !o.correct;
        }).length;
        var counts = document.createElement('span');
        counts.className = 'fom-chip-counts';
        var ok = document.createElement('span');
        ok.className = 'fom-chip-ok';
        ok.textContent = '\u2713 ' + correct;
        var no = document.createElement('span');
        no.className = 'fom-chip-no';
        no.textContent = '\u2717 ' + wrong;
        counts.appendChild(ok);
        counts.appendChild(no);
        chip.appendChild(counts);
      }
      else {
        var prog = document.createElement('span');
        prog.className = 'fom-chip-prog';
        prog.textContent = found + ' | ' + task.shapes.length;
        chip.appendChild(prog);
      }

      var free = self.params.behaviour.navigation !== 'fixed';
      var answering = !self.taskChecked(self.current);
      // Per-task checking: tasks stay navigable via the tabs (like the other
      // content types). Otherwise keep the original find-game rules.
      chip.disabled = self.perTask()
        ? !free
        : (answering ? (!free || resolved) : !sepA);
      if (!chip.disabled) {
        chip.addEventListener('click', function () {
          self.current = ti;
          // Moving to a not-yet-checked task leaves the solution view.
          if (self.perTask() && !self.taskChecked(ti)) {
            self.solutionsShown = false;
          }
          self.refresh();
        });
      }
      self.tabsEl.appendChild(chip);
    });

    // Skip stays in place (sibling of the tabs); only toggle its visibility.
    if (self.skipBtn) {
      var playing = !self.taskChecked(self.current);
      self.skipBtn.style.display =
        (playing && self.current >= 0) ? '' : 'none';
    }
  };

  // Show transient correct/wrong feedback at the click position (cursor).
  FindOnMap.prototype.flashFeedbackAt = function (pos, text, kind) {
    var self = this;
    self.feedbackEl.textContent = text; // keep for aria-live / screen readers
    if (!self.mapInner) {
      return;
    }
    var el = document.createElement('div');
    el.className = 'fom-cursor-feedback fom-cursor-feedback-' + kind;
    el.textContent = text;
    el.style.left = (Math.min(1, Math.max(0, pos[0])) * 100) + '%';
    el.style.top = (Math.min(1, Math.max(0, pos[1])) * 100) + '%';
    self.mapInner.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) {
        el.parentNode.removeChild(el);
      }
    }, 1100);
  };

  FindOnMap.prototype.flashFeedback = function (text, kind) {
    var self = this;
    self.feedbackEl.textContent = text;
    self.feedbackEl.className = 'fom-feedback fom-feedback-' + kind;
    clearTimeout(self.feedbackTimer);
    self.feedbackTimer = setTimeout(function () {
      self.feedbackEl.textContent = '';
    }, 1800);
  };

  // ----------------------------------------------------------- finish/score

  // Per-task object results (click model). Returns, per task, an array of
  // objects: { correct, inMax }.
  //  - single-object task with mandatory OFF: all parts = ONE object, correct
  //    only when every part is found;
  //  - otherwise each part is one object; when mandatory objects are allowed,
  //    an optional object counts toward the max only when it is found.
  FindOnMap.prototype.objectResults = function () {
    var self = this;
    var allowMand = self.allowMandatory;
    return self.tasks.map(function (task, ti) {
      var st = self.status[ti] || [];
      if (task.singleObject && !allowMand) {
        var allFound = task.shapes.length > 0 && task.shapes.every(function (s, i) {
          return st[i] === 'found';
        });
        return [{ correct: allFound, inMax: true }];
      }
      return task.shapes.map(function (shape, i) {
        var correct = st[i] === 'found';
        var mandatory = !allowMand || shape.mandatory !== false;
        return { correct: correct, inMax: mandatory || correct };
      });
    });
  };

  FindOnMap.prototype.correctObjects = function () {
    var n = 0;
    this.objectResults().forEach(function (objs) {
      objs.forEach(function (o) { if (o.correct) { n++; } });
    });
    return n;
  };

  FindOnMap.prototype.maxObjects = function () {
    var n = 0;
    this.objectResults().forEach(function (objs) {
      objs.forEach(function (o) { if (o.inMax) { n++; } });
    });
    return Math.max(1, n);
  };

  FindOnMap.prototype.computeScore = function () {
    var self = this;
    var raw = self.correctObjects() -
      self.params.behaviour.penalty * self.wrongTotal;
    return Math.max(0, Math.round(raw * 100) / 100);
  };

  FindOnMap.prototype.check = function (silent) {
    var self = this;
    self.solutionsShown = false;
    var markFailed = function (ti) {
      self.status[ti] = self.status[ti].map(function (s) {
        return s === 'pending' ? 'failed' : s;
      });
    };
    if (self.perTask()) {
      if (self.current >= 0) {
        markFailed(self.current);
        self.checkedTasks[self.current] = true;
      }
    }
    else {
      self.tasks.forEach(function (t, i) { markFailed(i); });
      self.checkedTasks = self.tasks.map(function () { return true; });
    }

    // Score line + xAPI only once every task has been checked.
    if (self.allChecked()) {
      var score = self.computeScore();
      var max = self.getMaxScore();
      self.resultEl.textContent = (self.params.l10n.result ||
        'You got @score out of @total points.')
        .replace('@score', score)
        .replace('@total', max);
      if (!silent) {
        self.triggerXAPIScored(score, max, 'answered', true, score >= max);
      }
    }
    else {
      self.resultEl.textContent = '';
    }
    self.refresh();
  };

  // -------------------------------------------------- question type contract

  FindOnMap.prototype.getAnswerGiven = function () {
    return this.anyChecked() || this.wrongTotal > 0 ||
      this.status.some(function (taskStatus) {
        return taskStatus.some(function (s) {
          return s !== 'pending';
        });
      });
  };

  FindOnMap.prototype.getScore = function () {
    return this.computeScore();
  };

  FindOnMap.prototype.getMaxScore = function () {
    return this.maxObjects();
  };

  FindOnMap.prototype.showSolutions = function () {
    var self = this;
    if (!self.anyChecked()) {
      self.check(true);
    }
    self.solutionsShown = true;
    self.refresh();
  };

  FindOnMap.prototype.resetTask = function () {
    var self = this;
    self.initState();
    self.resultEl.textContent = '';
    self.feedbackEl.textContent = '';
    self.refresh();
  };

  // ------------------------------------------- tulemused Moodle'ile (xAPI)

  /**
   * Iga ülesande punktid { raw, max } — sama arvestus mis koondskooril
   * (computeScore): leitud objektid miinus trahv selle ülesande valede
   * klõpsude eest, alla nulli ei lähe — ja objektide kaupa tulemus
   * items: [{ label, correct, inMax }].
   */
  FindOnMap.prototype.getTaskScores = function () {
    var self = this;
    var penalty = self.params.behaviour.penalty || 0;
    return self.objectResults().map(function (objs, ti) {
      var shapes = self.tasks[ti].shapes;
      var names = shapes.map(function (s, i) {
        return stripTags(s.name).replace(/\s+/g, ' ').trim() || ('#' + (i + 1));
      });
      var raw = 0;
      var max = 0;
      var items = objs.map(function (o, k) {
        if (o.correct) { raw++; }
        if (o.inMax) { max++; }
        // Üks objekt mitmest osast: rida kannab kõigi osade nimesid.
        var label = (objs.length !== shapes.length) ? names.join(', ') : names[k];
        return { label: label, correct: o.correct, inMax: o.inMax };
      });
      var wrong = (self.taskWrong && self.taskWrong[ti]) || 0;
      raw = Math.max(0, Math.round((raw - penalty * wrong) * 100) / 100);
      return { raw: raw, max: max, items: items };
    });
  };

  /**
   * Ülesannete kaupa xAPI-laused (getXAPIData lapsed). Objekti ID saab lõppu
   * "?subContentId=task-N": Moodle (mod_h5pactivity) seob sellised laused
   * sama katse alla. Tüüp 'choice': Moodle'i aruandes on iga objekt rida
   * (õige vastus / õpilase vastus) ja all ülesande skoor. firstNum on
   * esimese ülesande number (vaikimisi 1); OnMap annab siia oma sakinumbri.
   */
  FindOnMap.prototype.getXAPITaskStatements = function (firstNum) {
    var self = this;
    var n0 = firstNum || 1;
    return self.getTaskScores().map(function (sc, ti) {
      var num = n0 + ti;
      var event = self.createXAPIEventTemplate('answered');
      var st = event.data.statement;
      var parentId = st.object.id || '';
      st.object.id = parentId +
        (parentId.indexOf('?subContentId=') >= 0 ? '-' : '?subContentId=') +
        'task-' + num;
      var definition = event.getVerifiedStatementValue(['object', 'definition']);
      var label = String(self.params.l10n.taskLabel || '@num').replace('@num', num);
      var text = stripTags(self.tasks[ti].instruction).replace(/\s+/g, ' ').trim();
      definition.description = { 'en-US': text ? label + ': ' + text : label };
      definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
      definition.interactionType = 'choice';
      definition.choices = sc.items.map(function (it, k) {
        return { id: String(k), description: { 'en-US': it.label } };
      });
      definition.correctResponsesPattern = [sc.items.map(function (it, k) {
        return it.inMax ? String(k) : null;
      }).filter(function (x) { return x !== null; }).join('[,]')];
      event.setScoredResult(sc.raw, sc.max, self, true, sc.raw >= sc.max);
      st.result.response = sc.items.map(function (it, k) {
        return it.correct ? String(k) : null;
      }).filter(function (x) { return x !== null; }).join('[,]');
      st.context = st.context || {};
      st.context.contextActivities = st.context.contextActivities || {};
      st.context.contextActivities.parent = [{ id: parentId, objectType: 'Activity' }];
      return { statement: st };
    });
  };

  FindOnMap.prototype.getXAPIData = function () {
    var self = this;
    var event = self.createXAPIEventTemplate('answered');
    var definition = event.getVerifiedStatementValue(['object', 'definition']);
    definition.description = {
      'en-US': self.params.taskDescription || 'Find on Map'
    };
    definition.type = 'http://adlnet.gov/expapi/activities/cmi.interaction';
    // 'compound': koondlause, mille üksikasjad on lastes (ülesannete kaupa).
    definition.interactionType = 'compound';
    event.setScoredResult(self.getScore(), self.getMaxScore(), self, true,
      self.getScore() >= self.getMaxScore());
    return {
      statement: event.data.statement,
      children: self.getXAPITaskStatements(1)
    };
  };

  FindOnMap.prototype.getTitle = function () {
    return H5P.createTitle((this.extras.metadata &&
      this.extras.metadata.title) || 'Find on Map');
  };

  FindOnMap.prototype.getCurrentState = function () {
    var self = this;
    if (!self.getAnswerGiven()) {
      return;
    }
    return {
      status: self.status,
      taskWrong: self.taskWrong,
      wrongTotal: self.wrongTotal,
      current: self.current,
      checkedTasks: self.checkedTasks
    };
  };

  return FindOnMap;
})(H5P.jQuery, H5P.EventDispatcher);

(() => {
  const namespace = ['http:', '', 'www.w3.org', '2000', 'svg'].join('/');
  const diagrams = new WeakMap();
  let nextId = 0;

  function svg(tag, attributes = {}, content) {
    const element = document.createElementNS(namespace, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (content != null) element.textContent = content;
    return element;
  }

  function center(node) {
    return { x: node.x + node.w / 2, y: node.y + node.h / 2 };
  }

  function boundary(from, to) {
    const a = center(from);
    const b = center(to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const scale = Math.max(Math.abs(dx) / (from.w / 2), Math.abs(dy) / (from.h / 2));
    return scale ? { x: a.x + dx / scale, y: a.y + dy / scale } : a;
  }

  function diagram(el, { nodes, edges = [], viewBox }) {
    const root = svg('svg', {
      class: 'anim-diagram',
      viewBox: viewBox ?? `0 0 ${Math.max(...nodes.map(node => node.x + node.w)) + 24} ${Math.max(...nodes.map(node => node.y + node.h)) + 24}`,
      role: 'img',
      'aria-label': el.getAttribute('aria-label') || '구조 다이어그램'
    });
    const nodeMap = new Map(nodes.map(node => [node.id, { ...node }]));
    const markerId = `deck-arrow-${++nextId}`;
    const defs = svg('defs');
    const marker = svg('marker', {
      id: markerId, viewBox: '0 0 10 10', refX: 10, refY: 5,
      markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse'
    });
    marker.append(svg('path', { d: 'M 0 0 L 10 5 L 0 10 Z', class: 'anim-arrowhead' }));
    defs.append(marker);
    root.append(defs);

    for (const edge of edges) {
      const from = nodeMap.get(edge.from);
      const to = nodeMap.get(edge.to);
      const a = boundary(from, to);
      const b = boundary(to, from);
      root.append(svg('line', {
        x1: a.x, y1: a.y, x2: b.x, y2: b.y,
        class: 'anim-edge', 'marker-end': `url(#${markerId})`
      }));
      if (edge.label) {
        root.append(svg('text', {
          x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 9, class: 'anim-edge-label'
        }, edge.label));
      }
    }

    for (const node of nodeMap.values()) {
      const group = svg('g', { class: 'anim-node', 'data-node': node.id });
      const box = svg('rect', { x: node.x, y: node.y, width: node.w, height: node.h });
      const { x, y } = center(node);
      const badgeBackground = svg('rect', { y: node.y - 6, width: 0, height: 16, class: 'anim-badge-background' });
      const badge = svg('text', { x: node.x + node.w - 6, y: node.y + 2, class: 'anim-badge' });
      group.append(box, svg('text', { x, y, class: 'anim-node-label' }, node.label), badgeBackground, badge);
      root.append(group);
      Object.assign(node, { box, badgeBackground, badge });
    }

    cancelWithin(el);
    el.replaceChildren(root);
    // clientWidth is measured before the stage transform scales the slide to fit.
    if (root.clientWidth) {
      root.style.setProperty('--diagram-label-size', `${14.2 * root.viewBox.baseVal.width / root.clientWidth}px`);
    }
    const result = { root, nodes: nodeMap, active: new Set() };
    diagrams.set(root, result);
    return result;
  }

  function track(diagram, animation, cleanup = () => {}) {
    const entry = {
      cancel() {
        animation.cancel();
        finish(false);
      }
    };
    function finish(completed) {
      if (diagram.active.delete(entry)) cleanup();
      return completed;
    }
    diagram.active.add(entry);
    return animation.finished.then(() => finish(true), () => finish(false));
  }

  function cancel(diagram) {
    for (const entry of diagram.active) entry.cancel();
  }

  function cancelWithin(el) {
    for (const root of el.querySelectorAll('.anim-diagram')) {
      const diagram = diagrams.get(root);
      if (diagram) cancel(diagram);
    }
  }

  function send(diagram, from, to, { label = '', color = 'var(--primary)', duration = 650 } = {}) {
    const source = diagram.nodes.get(from);
    const target = diagram.nodes.get(to);
    const a = boundary(source, target);
    const b = boundary(target, source);
    const token = svg('g', { class: 'anim-token' });
    token.style.setProperty('--token-color', color);
    const width = Math.max(24, Array.from(label).length * 14 + 16);
    token.append(svg('rect', { x: -width / 2, y: -12, width, height: 24, rx: 12 }));
    token.append(svg('text', { x: 0, y: 0 }, label));
    diagram.root.append(token);
    const animation = token.animate([
      { transform: `translate(${a.x}px, ${a.y}px)` },
      { transform: `translate(${b.x}px, ${b.y}px)` }
    ], { duration, easing: 'ease-in-out', fill: 'forwards' });
    return track(diagram, animation, () => token.remove());
  }

  function pulse(diagram, nodeId) {
    const animation = diagram.nodes.get(nodeId).box.animate([
      { strokeWidth: 2 },
      { stroke: 'var(--primary-ink)', strokeWidth: 6 },
      { strokeWidth: 2 }
    ], { duration: 420 });
    return track(diagram, animation);
  }

  function setBadge(diagram, nodeId, value) {
    const { badge, badgeBackground } = diagram.nodes.get(nodeId);
    badge.textContent = value ?? '';
    const textWidth = badge.getComputedTextLength();
    badgeBackground.setAttribute('x', badge.x.baseVal.getItem(0).value - textWidth - 4);
    badgeBackground.setAttribute('width', badge.textContent ? textWidth + 8 : 0);
  }

  window.Anim = { diagram, send, pulse, setBadge, cancel, cancelWithin };
})();

import { askName, byId, icon, iconButton, node, pressed } from './dom.mjs';
import { colors } from './shared/colors.mjs';
import { relationKinds } from './shared/relations.mjs';

const nodeDrag = 'application/x-foliora-study-node';

export class StudyView {
  constructor(api, actions) {
    this.api = api;
    this.actions = actions;
    this.map = byId('study-map');
    this.viewport = byId('map-viewport');
    this.inspector = byId('node-inspector');
    this.filter = '';
    this.zoom = 1;
    byId('add-sibling').addEventListener('click', () => { void this.addTopic(false); });
    byId('add-child').addEventListener('click', () => { void this.addTopic(true); });
    byId('study-inspect').addEventListener('click', () => {
      this.inspectorOpen = !this.inspectorOpen;
      this.renderInspector();
    });
    this.dropTarget(this.map, null);
    byId('map-center').addEventListener('click', () => {
      this.map.querySelector('.root-node')?.scrollIntoView({ block: 'center', inline: 'center' });
    });
    byId('map-minus').addEventListener('click', () => this.setZoom(this.zoom / 1.16));
    byId('map-plus').addEventListener('click', () => this.setZoom(this.zoom * 1.16));
    byId('map-zoom').addEventListener('click', () => this.setZoom(1));
    this.viewport.addEventListener('wheel', (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      this.setZoom(this.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12));
    }, { passive: false });
    this.viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button')) return;
      this.pan = { x: event.clientX, y: event.clientY, left: this.viewport.scrollLeft, top: this.viewport.scrollTop };
      this.viewport.setPointerCapture(event.pointerId);
      this.viewport.classList.add('map-dragging');
    });
    this.viewport.addEventListener('pointermove', (event) => {
      if (!this.pan) return;
      this.viewport.scrollLeft = this.pan.left + this.pan.x - event.clientX;
      this.viewport.scrollTop = this.pan.top + this.pan.y - event.clientY;
    });
    this.viewport.addEventListener('lostpointercapture', () => {
      this.pan = undefined;
      this.viewport.classList.remove('map-dragging');
    });
  }

  setZoom(scale) {
    const next = Math.max(0.45, Math.min(2.5, scale));
    const center = this.viewport.clientWidth / 2;
    const top = this.viewport.scrollTop * next / this.zoom;
    const left = (this.viewport.scrollLeft + center) * next / this.zoom - center;
    this.zoom = next;
    this.map.style.setProperty('--map-zoom', String(next));
    byId('map-zoom').textContent = Math.round(next * 100) + '%';
    this.viewport.scrollTop = top;
    this.viewport.scrollLeft = left;
  }

  setStudy(study) {
    if (study?.id !== this.study?.id) {
      this.selectedId = null;
      this.inspectorOpen = false;
      this.filter = '';
      this.setZoom(1);
      this.viewport.scrollTop = this.viewport.scrollLeft = 0;
    }
    this.study = study;
    if (study) this.render();
  }

  selected() {
    return this.study?.nodes.find(({ id }) => id === this.selectedId);
  }

  async edit(apply, select = false) {
    const study = this.study?.id;
    if (!study) return;
    try {
      const result = await apply(study);
      const snapshot = await this.api.openStudy(study);
      if (this.study?.id !== study) return;
      if (select) {
        this.selectedId = result;
        this.inspectorOpen = true;
        this.filter = '';
      }
      this.actions.apply(snapshot);
      if (select) this.map.querySelector('.map-node[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } catch (error) {
      this.actions.notice(error.message);
    }
  }

  async addTopic(child) {
    const study = this.study?.id;
    const selected = this.selected();
    const parent = child ? (selected?.id ?? null) : (selected?.parent_id ?? null);
    const title = await askName(child ? '新建子主题' : '新建同级主题');
    if (title && study === this.study?.id) {
      await this.edit((id) => this.api.studyAddNode(id, { title, parent }), true);
    }
  }

  async addExcerpt(source) {
    const selected = this.selected();
    const parent = selected?.document_id ? selected.parent_id : selected?.id ?? null;
    const title = [...source.quote.replace(/\s+/g, ' ').trim()].slice(0, 60).join('');
    await this.edit((id) => this.api.studyAddNode(id, { title, parent, source }), true);
  }

  async rename(item) {
    const study = this.study?.id;
    const title = await askName('编辑节点', item.title);
    if (title && study === this.study?.id) {
      await this.edit((id) => this.api.studyRenameNode(id, item.id, title));
    }
  }

  select(item) {
    this.selectedId = item?.id ?? null;
    this.inspectorOpen = Boolean(item);
    this.filter = '';
    this.reflectSelection();
    this.renderInspector();
    if (item?.document_id) this.actions.jump(item);
  }

  reflectSelection() {
    for (const button of this.map.querySelectorAll('.map-node')) {
      button.setAttribute('aria-pressed', String(button.dataset.id === (this.selectedId ?? '')));
    }
    byId('add-sibling').disabled = !this.selectedId;
  }

  dropTarget(target, parent) {
    const isNode = (event) => event.dataTransfer.types.includes(nodeDrag);
    target.addEventListener('dragover', (event) => {
      if (!isNode(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      if (parent) target.classList.add('drop-target');
    });
    target.addEventListener('dragleave', () => target.classList.remove('drop-target'));
    target.addEventListener('drop', (event) => {
      if (!isNode(event)) return;
      event.preventDefault();
      event.stopPropagation();
      target.classList.remove('drop-target');
      const child = event.dataTransfer.getData(nodeDrag);
      if (child && child !== parent) void this.edit((id) => this.api.studyMoveNode(id, child, parent));
    });
  }

  render() {
    const study = this.study;
    const children = new Map();
    const edges = new Map();
    for (const item of study.nodes) {
      if (!children.has(item.parent_id)) children.set(item.parent_id, []);
      children.get(item.parent_id).push(item);
    }
    for (const edge of study.relations) {
      if (!edges.has(edge.evidence_id)) edges.set(edge.evidence_id, new Set());
      edges.get(edge.evidence_id).add(edge.kind);
    }

    this.map.replaceChildren();
    const root = node('button', 'map-node root-node', study.title);
    root.type = 'button';
    root.dataset.id = '';
    root.title = '学习集根节点';
    root.addEventListener('click', () => this.select());
    this.dropTarget(root, null);
    this.map.append(root);
    const branches = node('ul', 'map-branches');
    this.map.append(branches);

    const append = (list, items) => {
      for (const item of items) {
        const branch = node('li', 'map-branch');
        const button = node('button', 'map-node ' + (item.document_id ? 'source-node' : 'topic-node'));
        button.type = 'button';
        button.dataset.id = item.id;
        button.draggable = true;
        button.title = item.document_id ? '定位至原文' : '查看节点与证据';
        button.addEventListener('click', () => this.select(item));
        button.addEventListener('dblclick', () => { void this.rename(item); });
        button.addEventListener('dragstart', (event) => {
          event.dataTransfer.setData(nodeDrag, item.id);
          event.dataTransfer.effectAllowed = 'move';
        });
        this.dropTarget(button, item.id);
        button.append(node('span', 'map-node-title', item.title));
        if (item.document_id) {
          button.style.setProperty('--node-tint', colors[item.color].ink);
          button.append(icon('file-text'));
        }
        if (edges.has(item.id)) {
          const kinds = node('span', 'node-badges');
          for (const kind of edges.get(item.id)) kinds.append(this.badge(kind));
          button.append(kinds);
        }
        branch.append(button);
        list.append(branch);
        const descendants = children.get(item.id);
        if (descendants?.length) {
          const childList = node('ul', 'map-branches');
          branch.append(childList);
          append(childList, descendants);
        }
      }
    };
    append(branches, children.get(null) ?? []);
    if (!study.nodes.length) branches.append(node('li', 'map-empty', '添加子主题，或从右侧原文摘录。'));
    byId('study-name').textContent = study.title;
    byId('node-count').textContent = study.nodes.length + ' 个主题';
    this.reflectSelection();
    this.renderInspector();
  }

  badge(kind) {
    const badge = node('span', 'relation-badge', relationKinds[kind]);
    badge.dataset.kind = kind;
    return badge;
  }

  renderInspector() {
    const item = this.selected();
    this.inspector.hidden = !this.inspectorOpen;
    pressed('study-inspect', Boolean(this.inspectorOpen));
    if (!this.inspectorOpen) return;
    this.inspector.replaceChildren();
    if (!item) {
      this.inspector.append(node('p', 'inspector-empty', '选中一个观点或摘录。'));
      return;
    }
    const heading = node('header', 'inspector-heading');
    heading.append(node('h2', '', item.title), iconButton('pencil', '编辑节点', () => { void this.rename(item); }));
    this.inspector.append(heading);
    if (item.document_id) this.renderSource(item);
    else this.renderEvidence(item);
  }

  documentLabel(item) {
    const document = this.study.documents.find(({ id }) => id === item.document_id);
    return (document?.title ?? '源文档') + ' · 第 ' + item.page + ' 页';
  }

  renderSource(item) {
    const source = node('button', 'source-button', this.documentLabel(item));
    source.append(icon('arrow-up-right'));
    source.addEventListener('click', () => this.actions.jump(item));
    this.inspector.append(source, node('p', 'inspector-quote', item.quote));
    const claims = this.study.nodes.filter((entry) => !entry.document_id);
    if (!claims.length) {
      this.inspector.append(node('p', 'inspector-empty', '先添加一个观点，即可关联这条摘录。'));
      return;
    }
    const form = node('form', 'relation-form');
    const target = node('select');
    target.setAttribute('aria-label', '选择观点');
    target.append(new Option('选择观点', ''));
    target.required = true;
    for (const claim of claims) target.append(new Option(claim.title, claim.id));
    const kind = node('select');
    kind.setAttribute('aria-label', '关系类型');
    for (const [value, label] of Object.entries(relationKinds)) kind.append(new Option(label, value));
    const submit = node('button', 'primary', '关联');
    submit.type = 'submit';
    form.append(target, kind, submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.edit((id) => this.api.studyRelate(id, { evidence: item.id, claim: target.value, kind: kind.value }));
    });
    this.inspector.append(form);
    for (const edge of this.study.relations.filter(({ evidence_id }) => evidence_id === item.id)) {
      const claim = claims.find(({ id }) => id === edge.claim_id);
      if (!claim) continue;
      const row = node('div', 'relation-row');
      const button = node('button', 'relation-target', claim.title);
      button.addEventListener('click', () => this.select(claim));
      row.append(this.badge(edge.kind), button,
        iconButton('x', '解除关系', () => { void this.edit((id) => this.api.studyUnlink(id, edge.id)); }));
      this.inspector.append(row);
    }
  }

  renderEvidence(item) {
    const toolbar = node('div', 'relation-filters');
    const types = { '': '全部', ...relationKinds };
    for (const [kind, label] of Object.entries(types)) {
      const button = node('button', '', label);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(kind === this.filter));
      button.addEventListener('click', () => {
        this.filter = kind;
        this.renderInspector();
        this.inspector.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      });
      toolbar.append(button);
    }
    this.inspector.append(toolbar);
    const links = this.study.relations.filter(({ claim_id, kind }) => claim_id === item.id && (!this.filter || this.filter === kind));
    if (!links.length) this.inspector.append(node('p', 'inspector-empty', this.filter ? '没有此类型的证据。' : '从摘录节点关联证据。'));
    for (const edge of links) {
      const excerpt = this.study.nodes.find(({ id }) => id === edge.evidence_id);
      if (!excerpt) continue;
      const row = node('div', 'relation-row');
      const source = node('button', 'evidence-source');
      source.append(this.badge(edge.kind), node('span', '', excerpt.title), node('small', '', this.documentLabel(excerpt)));
      source.addEventListener('click', () => this.actions.jump(excerpt));
      row.append(source, iconButton('x', '解除关系', () => { void this.edit((id) => this.api.studyUnlink(id, edge.id)); }));
      this.inspector.append(row);
    }
  }
}

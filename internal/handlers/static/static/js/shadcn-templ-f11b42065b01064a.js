// components/baseui/composite.js
// Port of @base-ui/react internals/composite (1.6.0): useCompositeRoot.ts,
// useCompositeItem.ts and composite.ts, with floating-ui-react's
// utils/composite.ts list helpers, which use_list_navigation.js shares. One tab stop for a group of items,
// the arrow keys move it by orientation, optionally Home and End, with loop.
//
//   const composite = window.templ.composite.useCompositeRoot(root, options)
//   composite.highlight(index)   onHighlightedIndexChange from the component
//   composite.index()            the highlighted index
//   composite.relayKeyboardEvent(event)   a key from a part portaled out of the root
//   composite.cleanup()
//
//   items()                the items in order (elementsRef)
//   loopFocus              default true
//   orientation            "horizontal", "vertical" or "both" (default)
//   rtl()                  the direction
//   enableHomeAndEndKeys   default false
//   stopEventPropagation   default true, CompositeRoot's
//   disabledIndices        an array, a function, or undefined for the DOM
//   modifierKeys           modifiers that do not cancel the navigation
//   highlightItemOnHover   default false, or a function read on every move
//   itemTabIndex           default true; false when the items render their
//                          own tabIndex over the composite one (NavigationMenu)
//   onHighlightedIndexChange(index)   after the highlight moved
//
// The root sets the default tab stop once on creation (onMapChange): the item
// with data-composite-item-active, or the first enabled one when the first
// is disabled. The items' tabIndex follows the highlight.
(function () {
  "use strict";

  const ACTIVE_COMPOSITE_ITEM = "data-composite-item-active";
  const ARROW_UP = "ArrowUp";
  const ARROW_DOWN = "ArrowDown";
  const ARROW_LEFT = "ArrowLeft";
  const ARROW_RIGHT = "ArrowRight";
  const HOME = "Home";
  const END = "End";
  const HORIZONTAL_KEYS = new Set([ARROW_LEFT, ARROW_RIGHT]);
  const HORIZONTAL_KEYS_WITH_EXTRA_KEYS = new Set([ARROW_LEFT, ARROW_RIGHT, HOME, END]);
  const VERTICAL_KEYS = new Set([ARROW_UP, ARROW_DOWN]);
  const VERTICAL_KEYS_WITH_EXTRA_KEYS = new Set([ARROW_UP, ARROW_DOWN, HOME, END]);
  const ARROW_KEYS = new Set([...HORIZONTAL_KEYS, ...VERTICAL_KEYS]);
  const COMPOSITE_KEYS = new Set([...ARROW_KEYS, HOME, END]);
  const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

  const t = () => window.templ.tabbable;

  // ----- utils/composite.ts: the list helpers, shared with use_list_navigation.js

  function isIndexOutOfListBounds(list, index) {
    return index < 0 || index >= list.length;
  }

  function isListIndexDisabled(list, index, disabledIndices) {
    const isExplicitlyDisabled = typeof disabledIndices === "function"
      ? disabledIndices(index)
      : disabledIndices?.includes(index) ?? false;
    if (isExplicitlyDisabled) return true;
    const element = list[index];
    if (!element) return false;
    if (!t().isElementVisible(element)) return true;
    return !disabledIndices && (element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true");
  }

  function findNonDisabledListIndex(list, { startingIndex = -1, decrement = false, disabledIndices, amount = 1 } = {}) {
    let index = startingIndex;
    do {
      index += decrement ? -amount : amount;
    } while (index >= 0 && index <= list.length - 1 && isListIndexDisabled(list, index, disabledIndices));
    return index;
  }

  function getMinListIndex(list, disabledIndices) {
    return findNonDisabledListIndex(list, { disabledIndices });
  }

  function getMaxListIndex(list, disabledIndices) {
    return findNonDisabledListIndex(list, { decrement: true, startingIndex: list.length, disabledIndices });
  }

  const list = () => ({ isIndexOutOfListBounds, isListIndexDisabled, findNonDisabledListIndex, getMinListIndex, getMaxListIndex });

  function isNativeInput(element) {
    if (element instanceof HTMLElement && element.tagName === "INPUT" && element.selectionStart != null) return true;
    return element instanceof HTMLElement && element.tagName === "TEXTAREA";
  }

  function isElementDisabled(element) {
    return element == null || element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";
  }

  function getOffset(ancestor, element, side) {
    const propName = side === "left" ? "offsetLeft" : "offsetTop";
    let result = 0;
    while (element.offsetParent) {
      result += element[propName];
      if (element.offsetParent === ancestor) break;
      element = element.offsetParent;
    }
    return result;
  }

  function getStyles(element) {
    const styles = getComputedStyle(element);
    return {
      scrollMarginTop: parseFloat(styles.scrollMarginTop) || 0,
      scrollMarginRight: parseFloat(styles.scrollMarginRight) || 0,
      scrollMarginBottom: parseFloat(styles.scrollMarginBottom) || 0,
      scrollMarginLeft: parseFloat(styles.scrollMarginLeft) || 0,
      scrollPaddingTop: parseFloat(styles.scrollPaddingTop) || 0,
      scrollPaddingRight: parseFloat(styles.scrollPaddingRight) || 0,
      scrollPaddingBottom: parseFloat(styles.scrollPaddingBottom) || 0,
      scrollPaddingLeft: parseFloat(styles.scrollPaddingLeft) || 0,
    };
  }

  function scrollIntoViewIfNeeded(scrollContainer, element, direction, orientation) {
    if (!scrollContainer || !element || !element.scrollTo) return;
    let targetX = scrollContainer.scrollLeft;
    let targetY = scrollContainer.scrollTop;
    const isOverflowingX = scrollContainer.clientWidth < scrollContainer.scrollWidth;
    const isOverflowingY = scrollContainer.clientHeight < scrollContainer.scrollHeight;
    if (isOverflowingX && orientation !== "vertical") {
      const elementOffsetLeft = getOffset(scrollContainer, element, "left");
      const containerStyles = getStyles(scrollContainer);
      const elementStyles = getStyles(element);
      const overflowsRight = elementOffsetLeft + element.offsetWidth + elementStyles.scrollMarginRight >
        scrollContainer.scrollLeft + scrollContainer.clientWidth - containerStyles.scrollPaddingRight;
      const alignRight = elementOffsetLeft + element.offsetWidth + elementStyles.scrollMarginRight -
        scrollContainer.clientWidth + containerStyles.scrollPaddingRight;
      const alignLeft = elementOffsetLeft - elementStyles.scrollMarginLeft - containerStyles.scrollPaddingLeft;
      if (direction === "ltr") {
        if (overflowsRight) targetX = alignRight;
        else if (elementOffsetLeft - elementStyles.scrollMarginLeft < scrollContainer.scrollLeft + containerStyles.scrollPaddingLeft) targetX = alignLeft;
      }
      if (direction === "rtl") {
        if (elementOffsetLeft - elementStyles.scrollMarginRight < scrollContainer.scrollLeft + containerStyles.scrollPaddingLeft) targetX = alignLeft;
        else if (overflowsRight) targetX = alignRight;
      }
    }
    if (isOverflowingY && orientation !== "horizontal") {
      const elementOffsetTop = getOffset(scrollContainer, element, "top");
      const containerStyles = getStyles(scrollContainer);
      const elementStyles = getStyles(element);
      if (elementOffsetTop - elementStyles.scrollMarginTop < scrollContainer.scrollTop + containerStyles.scrollPaddingTop) {
        targetY = elementOffsetTop - elementStyles.scrollMarginTop - containerStyles.scrollPaddingTop;
      } else if (elementOffsetTop + element.offsetHeight + elementStyles.scrollMarginBottom >
        scrollContainer.scrollTop + scrollContainer.clientHeight - containerStyles.scrollPaddingBottom) {
        targetY = elementOffsetTop + element.offsetHeight + elementStyles.scrollMarginBottom -
          scrollContainer.clientHeight + containerStyles.scrollPaddingBottom;
      }
    }
    scrollContainer.scrollTo({ left: targetX, top: targetY, behavior: "auto" });
  }

  function isModifierKeySet(event, ignoredModifierKeys) {
    for (const key of MODIFIER_KEYS.values()) {
      if (ignoredModifierKeys.includes(key)) continue;
      if (event.getModifierState(key)) return true;
    }
    return false;
  }

  function useCompositeRoot(root, options) {
    const {
      items,
      loopFocus = true,
      orientation = "both",
      rtl = () => false,
      enableHomeAndEndKeys = false,
      stopEventPropagation = true,
      disabledIndices,
      modifierKeys = [],
      highlightItemOnHover = false,
      itemTabIndex = true,
      onHighlightedIndexChange: onChange,
    } = options;
    let highlightedIndex = 0;
    const direction = () => (rtl() ? "rtl" : "ltr");

    // useCompositeItem's tabIndex on every item.
    function applyTabIndex() {
      if (!itemTabIndex) return;
      items().forEach((item, index) => {
        item.tabIndex = index === highlightedIndex ? 0 : -1;
      });
    }

    function onHighlightedIndexChange(index, shouldScrollIntoView = false) {
      highlightedIndex = index;
      applyTabIndex();
      if (shouldScrollIntoView) scrollIntoViewIfNeeded(root, items()[index], direction(), orientation);
      onChange?.(index);
    }

    // onMapChange: the first population sets the default tab stop.
    const elements = items();
    const activeItem = elements.find((element) => element.hasAttribute(ACTIVE_COMPOSITE_ITEM)) ?? null;
    const activeIndex = activeItem ? elements.indexOf(activeItem) : -1;
    if (activeIndex !== -1) {
      highlightedIndex = activeIndex;
    } else if (list().isListIndexDisabled(elements, highlightedIndex, disabledIndices)) {
      // A disabled item does not hold the single tab stop: move it to the
      // first enabled one, or keep it when every item is disabled.
      const firstEnabledIndex = list().findNonDisabledListIndex(elements, { disabledIndices });
      if (!list().isIndexOutOfListBounds(elements, firstEnabledIndex)) highlightedIndex = firstEnabledIndex;
    }
    applyTabIndex();
    scrollIntoViewIfNeeded(root, activeItem, direction(), orientation);

    function onKeyDown(event) {
      const RELEVANT_KEYS = enableHomeAndEndKeys ? COMPOSITE_KEYS : ARROW_KEYS;
      if (!RELEVANT_KEYS.has(event.key)) return;
      if (isModifierKeySet(event, modifierKeys)) return;
      const elementsList = items();
      const isRtl = rtl();
      const horizontalForwardKey = isRtl ? ARROW_LEFT : ARROW_RIGHT;
      const horizontalBackwardKey = isRtl ? ARROW_RIGHT : ARROW_LEFT;
      const forwardKey = { horizontal: horizontalForwardKey, vertical: ARROW_DOWN, both: horizontalForwardKey }[orientation];
      const backwardKey = { horizontal: horizontalBackwardKey, vertical: ARROW_UP, both: horizontalBackwardKey }[orientation];
      const target = event.target;
      if (target != null && isNativeInput(target) && !isElementDisabled(target)) {
        const selectionStart = target.selectionStart;
        const selectionEnd = target.selectionEnd;
        const textContent = target.value ?? "";
        // Native textbox behavior: a text selection, arrowing forward before
        // the end, or backward after the start.
        if (selectionStart == null || event.shiftKey || selectionStart !== selectionEnd) return;
        if (event.key !== backwardKey && selectionStart < textContent.length) return;
        if (event.key !== forwardKey && selectionStart > 0) return;
      }
      let nextIndex = highlightedIndex;
      const minIndex = list().getMinListIndex(elementsList, disabledIndices);
      const maxIndex = list().getMaxListIndex(elementsList, disabledIndices);
      const forwardKeys = { horizontal: [horizontalForwardKey], vertical: [ARROW_DOWN], both: [horizontalForwardKey, ARROW_DOWN] }[orientation];
      const backwardKeys = { horizontal: [horizontalBackwardKey], vertical: [ARROW_UP], both: [horizontalBackwardKey, ARROW_UP] }[orientation];
      const preventedKeys = {
        horizontal: enableHomeAndEndKeys ? HORIZONTAL_KEYS_WITH_EXTRA_KEYS : HORIZONTAL_KEYS,
        vertical: enableHomeAndEndKeys ? VERTICAL_KEYS_WITH_EXTRA_KEYS : VERTICAL_KEYS,
        both: RELEVANT_KEYS,
      }[orientation];
      if (enableHomeAndEndKeys) {
        if (event.key === HOME) nextIndex = minIndex;
        else if (event.key === END) nextIndex = maxIndex;
      }
      if (nextIndex === highlightedIndex && (forwardKeys.includes(event.key) || backwardKeys.includes(event.key))) {
        if (loopFocus && nextIndex === maxIndex && forwardKeys.includes(event.key)) {
          nextIndex = minIndex;
        } else if (loopFocus && nextIndex === minIndex && backwardKeys.includes(event.key)) {
          nextIndex = maxIndex;
        } else {
          nextIndex = list().findNonDisabledListIndex(elementsList, {
            startingIndex: nextIndex,
            decrement: backwardKeys.includes(event.key),
            disabledIndices,
          });
        }
      }
      if (nextIndex !== highlightedIndex && !list().isIndexOutOfListBounds(elementsList, nextIndex)) {
        if (stopEventPropagation) event.stopPropagation();
        if (preventedKeys.has(event.key)) event.preventDefault();
        onHighlightedIndexChange(nextIndex, true);
        // After a focus manager's return focus.
        queueMicrotask(() => items()[nextIndex]?.focus());
      }
    }

    // The root's onFocus: a native input selects its text.
    function onFocus(event) {
      if (isNativeInput(event.target)) event.target.setSelectionRange(0, event.target.value.length ?? 0);
    }

    // useCompositeItem's onFocus and onMouseMove, delegated.
    function itemOf(target) {
      return items().find((item) => item === target || item.contains(target)) ?? null;
    }

    function onItemFocus(event) {
      const item = itemOf(event.target);
      if (item) onHighlightedIndexChange(items().indexOf(item));
    }

    function onItemMouseMove(event) {
      if (!(typeof highlightItemOnHover === "function" ? highlightItemOnHover() : highlightItemOnHover)) return;
      const item = itemOf(event.target);
      if (!item) return;
      const disabled = item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true";
      if (items().indexOf(item) !== highlightedIndex && !disabled) item.focus();
    }

    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("focusin", onFocus);
    root.addEventListener("focusin", onItemFocus);
    root.addEventListener("mousemove", onItemMouseMove);

    return {
      highlight: (index) => onHighlightedIndexChange(index),
      index: () => highlightedIndex,
      relayKeyboardEvent: onKeyDown,
      cleanup() {
        root.removeEventListener("keydown", onKeyDown);
        root.removeEventListener("focusin", onFocus);
        root.removeEventListener("focusin", onItemFocus);
        root.removeEventListener("mousemove", onItemMouseMove);
      },
    };
  }

  window.templ = window.templ || {};
  window.templ.composite = {
    useCompositeRoot,
    ACTIVE_COMPOSITE_ITEM,
    isIndexOutOfListBounds,
    isListIndexDisabled,
    findNonDisabledListIndex,
    getMinListIndex,
    getMaxListIndex,
  };
})();

// components/baseui/direction.js
// Port of @base-ui/react internals/direction-context (1.6.0): useDirection.
// The direction comes from the nearest DirectionProvider, "ltr" without
// one, never from CSS: a dir="rtl" attribute alone changes the layout, not
// Base UI's keyboard and positioning logic. DirectionProvider renders no
// element; the parts below one carry its value as data-templ-direction (a
// context React keeps in memory), and portaled parts reach it through their
// portal owner.
//
//   window.templ.direction.useDirection(element)   "ltr" or "rtl"
(function () {
  "use strict";

  function useDirection(element) {
    for (let node = element; node; node = window.templ.portal?.treeParent(node) ?? node.parentElement) {
      const direction = node.getAttribute?.("data-templ-direction");
      if (direction) return direction === "rtl" ? "rtl" : "ltr";
    }
    return "ltr";
  }

  window.templ = window.templ || {};
  window.templ.direction = { useDirection };
})();

// components/baseui/floating_focus_manager.js
// Port of @base-ui/react floating-ui-react/components/FloatingFocusManager.tsx
// (1.6.0), with utils/FocusGuard.tsx and floating-ui-react/utils/enqueueFocus.ts.
//
// The component's effects become one handle that follows the popup:
//
//   const focus = window.templ.focusManager.useFloatingFocusManager(options)  on mount
//   focus.close(details)   when it closes, details { reason, event }
//   focus.unmount()        once it unmounted after its exit animation
//
//   floating                  the floating element (positioner, or the popup itself)
//   reference                 the trigger, the source's domReference
//   triggers                  every trigger of the popup (a list), default [reference]
//   modal                     traps focus with guards and hides the outside (default true)
//   initialFocus              true, false, an element, or fn(interactionType)
//   returnFocus               true, false, an element, or fn(closeType)
//   restoreFocus              false, true, or "popup"
//   closeOnFocusOut           default true
//   openInteractionType       "mouse", "touch", "pen", "keyboard", "", or null (programmatic)
//   previousFocusableElement, nextFocusableElement
//   getInsideElements         fn returning elements that count as inside
//   onOpenChange(open, reason, event)   requests the close
//
// The floating tree is the portal owner chain, like in use_dismiss.js: a
// child is an open focus manager whose floating element lies inside this one.
// The portal context is the [data-base-ui-portal] node around the floating
// element, see portal.js.
(function () {
  "use strict";

  const t = () => window.templ.tabbable;
  const webkit = typeof CSS !== "undefined" && !!CSS.supports?.("-webkit-backdrop-filter:none");
  const FOCUSABLE_ATTRIBUTE = "data-base-ui-focusable";
  const CLICK_TRIGGER_IDENTIFIER = "data-base-ui-click-trigger";
  const TYPEABLE_SELECTOR = "input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])";

  const instances = new Set();

  // ----- enqueueFocus -------------------------------------------------------

  // Returns a cancel for the queued focus.
  let rafId = 0;
  function enqueueFocus(el, options = {}) {
    const { preventScroll = false, sync = false, shouldFocus } = options;
    cancelAnimationFrame(rafId);
    const exec = () => {
      if (shouldFocus && !shouldFocus()) return;
      el?.focus({ preventScroll });
    };
    if (sync) {
      exec();
      return () => {};
    }
    const currentRafId = requestAnimationFrame(exec);
    rafId = currentRafId;
    return () => {
      if (rafId === currentRafId) {
        cancelAnimationFrame(currentRafId);
        rafId = 0;
      }
    };
  }

  // ----- FocusGuard -----------------------------------------------------------

  // A visually hidden tabbable span that hands focus on when it receives it.
  // @base-ui/utils/platform: VoiceOver may run on any Apple OS. Through
  // WebKit its virtual cursor only focuses focusable or button elements, so
  // the guards there are buttons the cursor can land on instead of hidden.
  const platform = (navigator.platform || "").toLowerCase();
  const ios = /^i(os$|p)/.test(platform) || (platform === "macintel" && navigator.maxTouchPoints > 1);
  const apple = ios || platform.startsWith("mac");
  const voiceOverGuards = apple && webkit;

  function createFocusGuard(type, onFocus) {
    const guard = document.createElement("span");
    if (type) guard.setAttribute("data-type", type);
    if (voiceOverGuards) guard.setAttribute("role", "button");
    else guard.setAttribute("aria-hidden", "true");
    guard.setAttribute("tabindex", "0");
    guard.setAttribute("data-base-ui-focus-guard", "");
    guard.style.cssText = "clip-path:inset(50%);overflow:hidden;white-space:nowrap;border:0;padding:0;width:1px;height:1px;margin:-1px;position:fixed;top:0;left:0";
    if (onFocus) guard.addEventListener("focus", onFocus);
    return guard;
  }

  // ----- helpers from the source's utils --------------------------------------

  const getTarget = (event) => event.composedPath?.()[0] || event.target;
  const isHTMLElement = (node) => node instanceof HTMLElement;
  const isTypeableElement = (element) => isHTMLElement(element) && element.matches(TYPEABLE_SELECTOR);
  const isTypeableCombobox = (element) => !!element && element.getAttribute("role") === "combobox" && isTypeableElement(element);
  const stopEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  // The element that takes focus: the one marked focusable inside a
  // positioning wrapper, or the floating element itself.
  function getFloatingFocusElement(floatingElement) {
    if (!floatingElement) return null;
    return floatingElement.hasAttribute(FOCUSABLE_ATTRIBUTE)
      ? floatingElement
      : floatingElement.querySelector(`[${FOCUSABLE_ATTRIBUTE}]`) || floatingElement;
  }

  function getFirstTabbableElement(container) {
    if (!container) return null;
    if (t().isTabbable(container)) return container;
    return t().tabbable(container)[0] || container;
  }

  // The React tree pendant, see use_dismiss.js.
  function withinTree(root, target) {
    for (let node = target; node; node = window.templ.portal.treeParent(node)) {
      if (node === root) return true;
    }
    return false;
  }

  function isVirtualClick(event) {
    if (event.pointerType === "" && event.isTrusted) return true;
    return event.detail === 0 && !event.pointerType;
  }

  function isVirtualPointerEvent(event) {
    return (event.width === 0 && event.height === 0) ||
      (event.width < 1 && event.height < 1 && event.pressure === 0 && event.detail === 0 && event.pointerType === "touch");
  }

  function getEventType(event, lastInteractionType) {
    if (!event) return lastInteractionType || "";
    if (event instanceof KeyboardEvent) return "keyboard";
    if (event instanceof FocusEvent) return lastInteractionType || "keyboard";
    if ("pointerType" in event) return event.pointerType || "keyboard";
    if ("touches" in event) return "touch";
    if (event instanceof MouseEvent) return lastInteractionType || (event.detail === 0 ? "keyboard" : "mouse");
    return "";
  }

  // The elements focused before a modal popup took focus, most recent last.
  const LIST_LIMIT = 20;
  let previouslyFocusedElements = [];
  function clearDisconnectedPreviouslyFocusedElements() {
    previouslyFocusedElements = previouslyFocusedElements.filter((entry) => entry.deref()?.isConnected);
  }
  function addPreviouslyFocusedElement(element) {
    clearDisconnectedPreviouslyFocusedElements();
    if (element && element.nodeName.toLowerCase() !== "body") {
      previouslyFocusedElements.push(new WeakRef(element));
      if (previouslyFocusedElements.length > LIST_LIMIT) previouslyFocusedElements = previouslyFocusedElements.slice(-LIST_LIMIT);
    }
  }
  function getPreviouslyFocusedElement() {
    clearDisconnectedPreviouslyFocusedElements();
    return previouslyFocusedElements[previouslyFocusedElements.length - 1]?.deref();
  }

  // A dialog without tabbable content takes the Tab stop itself. data-tabindex
  // marks the value Base UI wrote, so a user authored tabindex is left alone.
  function handleTabIndex(floatingFocusElement) {
    if (floatingFocusElement.hasAttribute("tabindex") && !floatingFocusElement.hasAttribute("data-tabindex")) return;
    if (!floatingFocusElement.getAttribute("role")?.includes("dialog")) return;
    const tabbableContent = t().focusable(floatingFocusElement).filter((element) => {
      const dataTabIndex = element.getAttribute("data-tabindex") || "";
      return t().isTabbable(element) || (element.hasAttribute("data-tabindex") && !dataTabIndex.startsWith("-"));
    });
    const tabIndex = floatingFocusElement.getAttribute("tabindex");
    if (tabbableContent.length === 0) {
      if (tabIndex !== "0") {
        floatingFocusElement.setAttribute("tabindex", "0");
        floatingFocusElement.setAttribute("data-tabindex", "0");
      }
    } else if (tabIndex !== "-1" || (floatingFocusElement.hasAttribute("data-tabindex") && floatingFocusElement.getAttribute("data-tabindex") !== "-1")) {
      floatingFocusElement.setAttribute("tabindex", "-1");
      floatingFocusElement.setAttribute("data-tabindex", "-1");
    }
  }

  // ----- the focus manager ------------------------------------------------------

  function useFloatingFocusManager(options) {
    const {
      floating,
      reference: domReference = null,
      modal = true,
      initialFocus = true,
      returnFocus = true,
      restoreFocus = false,
      closeOnFocusOut = true,
      previousFocusableElement = null,
      nextFocusableElement = null,
      getInsideElements,
      onOpenChange,
      // The element the guards wrap: the focus manager's children, the
      // floating focus element unless the popup holds a focusable list.
      guardsAround = null,
    } = options;
    // A reopened popup renders the manager again with this open's type.
    let openInteractionType = options.openInteractionType === undefined ? "" : options.openInteractionType;
    const triggers = [...(options.triggers || [domReference])].filter(Boolean);
    const doc = floating.ownerDocument;
    const floatingFocusElement = getFloatingFocusElement(floating);
    const portalNode = floating.closest("[data-base-ui-portal]");
    const ignoreInitialFocus = initialFocus === false;
    // A typeable combobox reference keeps focus in its input: no guards,
    // but the outside is still hidden.
    const isUntrappedTypeableCombobox = isTypeableCombobox(domReference) && ignoreInitialFocus;
    const self = { floating, reference: domReference, open: false };
    const cleanups = [];
    const openCleanups = [];

    let preventReturnFocus = false;
    let isPointerDown = false;
    let pointerDownOutside = false;
    let lastFocusedTabbable = null;
    let closeType = "";
    let lastInteractionType = "";
    let insideReactTree = false;
    let blurTimer = 0;
    let pointerDownTimer = 0;

    const getTabbableContent = (container = floatingFocusElement) => (container ? t().tabbable(container) : []);
    const getResolvedInsideElements = () => getInsideElements?.().filter((element) => element != null) ?? [];
    const on = (list, target, type, listener, capture) => {
      target.addEventListener(type, listener, !!capture);
      list.push(() => target.removeEventListener(type, listener, !!capture));
    };
    const isChild = (other) => other !== self && withinTree(floating, other.floating);
    const isAncestor = (other) => other !== self && withinTree(other.floating, floating);

    // Guards inside the floating tree: a modal trap, or for a non modal popup
    // in a portal the way back out through the portal's outside guards.
    const shouldRenderGuards = (modal ? !isUntrappedTypeableCombobox : true) && (portalNode != null || modal);
    let beforeGuard = null;
    let afterGuard = null;
    if (shouldRenderGuards) {
      beforeGuard = createFocusGuard("inside", (event) => {
        if (modal) {
          const els = getTabbableContent();
          enqueueFocus(els[els.length - 1]);
        } else if (portalNode) {
          preventReturnFocus = false;
          if (t().isOutsideEvent(event, portalNode)) {
            t().getNextTabbable(domReference)?.focus();
          } else {
            (previousFocusableElement || portalNode._templPortalGuards?.beforeOutside)?.focus();
          }
        }
      });
      afterGuard = createFocusGuard("inside", (event) => {
        if (modal) {
          enqueueFocus(getTabbableContent()[0]);
        } else if (portalNode) {
          if (closeOnFocusOut) preventReturnFocus = true;
          if (t().isOutsideEvent(event, portalNode)) {
            t().getPreviousTabbable(domReference)?.focus();
          } else {
            (nextFocusableElement || portalNode._templPortalGuards?.afterOutside)?.focus();
          }
        }
      });
      (guardsAround || floatingFocusElement).before(beforeGuard);
      (guardsAround || floatingFocusElement).after(afterGuard);
    }

    // Prevent Tab from escaping the modal when there is nothing tabbable.
    if (modal) {
      on(cleanups, doc, "keydown", (event) => {
        if (event.key === "Tab" && t().contains(floatingFocusElement, t().activeElement(doc)) &&
          getTabbableContent().length === 0 && !isUntrappedTypeableCombobox) {
          stopEvent(event);
        }
      });
    }

    // Close on focus out, and restore focus inside the floating tree.
    if (closeOnFocusOut) {
      const handlePointerDown = () => {
        isPointerDown = true;
        clearTimeout(pointerDownTimer);
        pointerDownTimer = setTimeout(() => {
          isPointerDown = false;
        }, 0);
      };
      const handleFocusIn = (event) => {
        const target = getTarget(event);
        if (t().isTabbable(target)) lastFocusedTabbable = target;
      };
      const handleFocusOutside = (event) => {
        const relatedTarget = event.relatedTarget;
        const currentTarget = event.currentTarget;
        const target = getTarget(event);
        // Focus lost to the body (a backdrop press): remember what had it, so a
        // confirmation dialog opened then can return focus there.
        if (modal && relatedTarget == null && target != null && t().contains(floating, target)) {
          addPreviouslyFocusedElement(target);
        }
        queueMicrotask(() => {
          const insideElements = getResolvedInsideElements();
          const portalGuards = portalNode?._templPortalGuards;
          const isRelatedFocusGuard = relatedTarget?.hasAttribute?.("data-base-ui-focus-guard") &&
            [beforeGuard, afterGuard, portalGuards?.beforeOutside, portalGuards?.afterOutside, previousFocusableElement, nextFocusableElement].includes(relatedTarget);
          const insideChild = [...instances].some((other) => isChild(other) && t().contains(other.floating, relatedTarget));
          // An ancestor's popup or its reference, not the ancestor's items.
          const toAncestor = [...instances].some((other) => isAncestor(other) &&
            ([other.floating, getFloatingFocusElement(other.floating)].includes(relatedTarget) || other.reference === relatedTarget));
          const movedToUnrelatedNode = !(
            t().contains(domReference, relatedTarget) ||
            withinTree(floating, relatedTarget) ||
            t().contains(relatedTarget, floating) ||
            t().contains(portalNode, relatedTarget) ||
            insideElements.some((element) => element === relatedTarget || t().contains(element, relatedTarget)) ||
            (relatedTarget != null && triggers.includes(relatedTarget)) ||
            triggers.some((trigger) => t().contains(trigger, relatedTarget)) ||
            isRelatedFocusGuard ||
            insideChild ||
            toAncestor
          );
          if (currentTarget === domReference && floatingFocusElement) handleTabIndex(floatingFocusElement);

          // Focus lost outside the floating tree when its element went away.
          if (restoreFocus && currentTarget !== domReference && !t().isElementVisible(target) && t().activeElement(doc) === doc.body) {
            if (isHTMLElement(floatingFocusElement)) {
              floatingFocusElement.focus();
              if (restoreFocus === "popup") {
                requestAnimationFrame(() => floatingFocusElement.focus());
                return;
              }
            }
            const tabbableContent = getTabbableContent();
            const prevTabbable = lastFocusedTabbable;
            const nodeToFocus = (prevTabbable && tabbableContent.includes(prevTabbable) ? prevTabbable : null) ||
              tabbableContent[tabbableContent.length - 1] || floatingFocusElement;
            if (isHTMLElement(nodeToFocus)) nodeToFocus.focus();
          }

          if (insideReactTree) {
            insideReactTree = false;
            return;
          }

          // Focus moved out of the floating tree with no portal guard to handle it.
          if ((isUntrappedTypeableCombobox ? true : !modal) && relatedTarget && movedToUnrelatedNode && !isPointerDown &&
            (isUntrappedTypeableCombobox || relatedTarget !== getPreviouslyFocusedElement())) {
            preventReturnFocus = true;
            onOpenChange?.(false, "focus-out", event);
          }
        });
      };
      // Focus leaving through a portaled child still counts as inside.
      const markInsideReactTree = () => {
        if (pointerDownOutside) return;
        insideReactTree = true;
        clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
          insideReactTree = false;
        }, 0);
      };
      if (isHTMLElement(domReference)) {
        on(cleanups, domReference, "focusout", handleFocusOutside);
        on(cleanups, domReference, "pointerdown", handlePointerDown);
      }
      on(cleanups, floating, "focusin", handleFocusIn);
      on(cleanups, floating, "focusout", handleFocusOutside);
      if (portalNode) on(cleanups, floating, "focusout", markInsideReactTree, true);
    }

    // The effects that run while open. A popup that opens again during its
    // exit animation runs them again on the same manager.
    function open(nextOpenInteractionType) {
      if (nextOpenInteractionType !== undefined) openInteractionType = nextOpenInteractionType;
      self.open = true;
      // The portal's outside guards render first, they count as inside below.
      window.templ.portal.setFocusManagerState(portalNode, { ...portalNode?._templFocusState, open: true });
      // Track pointer and keyboard interactions while open.
      on(openCleanups, doc, "pointerdown", (event) => {
        const target = getTarget(event);
        const insideElements = getResolvedInsideElements();
        const pointerTargetInside = t().contains(floating, target) || t().contains(domReference, target) ||
          t().contains(portalNode, target) || insideElements.some((element) => element === target || t().contains(element, target));
        pointerDownOutside = !pointerTargetInside;
        lastInteractionType = event.pointerType || "keyboard";
        if (target?.closest?.(`[${CLICK_TRIGGER_IDENTIFIER}]`)) {
          isPointerDown = true;
          clearTimeout(pointerDownTimer);
          pointerDownTimer = setTimeout(() => {
            isPointerDown = false;
          }, 0);
        }
      }, true);
      const clearPointerDownOutside = () => {
        pointerDownOutside = false;
      };
      on(openCleanups, doc, "pointerup", clearPointerDownOutside, true);
      on(openCleanups, doc, "pointercancel", clearPointerDownOutside, true);
      on(openCleanups, doc, "keydown", () => {
        lastInteractionType = "keyboard";
      }, true);
      openCleanups.push(clearPointerDownOutside);

      // Hide everything outside the floating tree from assistive tech while open.
      const nestedPortalNodes = Array.from(portalNode?.querySelectorAll("[data-base-ui-portal]") || []);
      const portalGuards = portalNode?._templPortalGuards;
      const insideElements = [
        floating, ...nestedPortalNodes, beforeGuard, afterGuard, portalGuards?.beforeOutside, portalGuards?.afterOutside,
        ...getResolvedInsideElements(), previousFocusableElement, nextFocusableElement,
        isUntrappedTypeableCombobox ? domReference : null,
      ].filter((x) => x != null);
      const ariaHiddenCleanup = window.templ.markOthers(insideElements, { ariaHidden: modal || isUntrappedTypeableCombobox, mark: false });
      const markerCleanup = window.templ.markOthers([floating, ...nestedPortalNodes].filter((x) => x != null));
      openCleanups.push(() => {
        markerCleanup();
        ariaHiddenCleanup();
      });

      // Focus the initial element.
      const previouslyFocusedElement = t().activeElement(doc);
      queueMicrotask(() => {
        const resolvedInitialFocus = typeof initialFocus === "function" ? initialFocus(openInteractionType || "") : initialFocus;
        if (resolvedInitialFocus === undefined || resolvedInitialFocus === false) return;
        if (t().contains(floatingFocusElement, previouslyFocusedElement)) return;
        const getDefaultFocusElement = () => getTabbableContent(floatingFocusElement)[0] || floatingFocusElement;
        let elToFocus = resolvedInitialFocus === true || resolvedInitialFocus === null ? getDefaultFocusElement() : resolvedInitialFocus;
        elToFocus = elToFocus || getDefaultFocusElement();
        const hadFocusInside = t().contains(floatingFocusElement, t().activeElement(doc));
        enqueueFocus(elToFocus, {
          preventScroll: elToFocus === floatingFocusElement,
          shouldFocus() {
            if (!self.open) return false;
            if (hadFocusInside) return true;
            const currentActiveElement = t().activeElement(doc);
            return !(currentActiveElement !== elToFocus && t().contains(floatingFocusElement, currentActiveElement));
          },
        });
      });
    }

    // Return focus targets, restored on unmount. Only a null interaction
    // type is a programmatic open.
    const elementFocusedBeforeOpen = t().activeElement(doc);
    const preferPreviousFocus = openInteractionType == null;
    addPreviouslyFocusedElement(elementFocusedBeforeOpen);

    function getReturnElement() {
      let resolved = typeof returnFocus === "function" ? returnFocus(closeType) : returnFocus;
      if (resolved === undefined || resolved === false) return null;
      if (resolved === null) resolved = true;
      const referenceReturnElement = domReference?.isConnected ? domReference : null;
      const previousReturnElement = elementFocusedBeforeOpen?.isConnected && elementFocusedBeforeOpen.nodeName.toLowerCase() !== "body"
        ? elementFocusedBeforeOpen
        : null;
      let defaultReturnElement = preferPreviousFocus
        ? previousReturnElement || referenceReturnElement
        : referenceReturnElement || previousReturnElement;
      if (!defaultReturnElement) defaultReturnElement = getPreviouslyFocusedElement() || null;
      if (typeof resolved === "boolean") return defaultReturnElement;
      return resolved || defaultReturnElement || null;
    }

    // The portal renders its outside guards for a non modal manager.
    window.templ.portal.setFocusManagerState(portalNode, {
      modal,
      closeOnFocusOut,
      open: false,
      onOpenChange,
      domReference,
      beforeInside: beforeGuard,
      afterInside: afterGuard,
    });
    if (floatingFocusElement) handleTabIndex(floatingFocusElement);
    instances.add(self);
    open();

    function close(details = {}) {
      if (!self.open) return;
      self.open = false;
      closeType = getEventType(details.event, lastInteractionType);
      if (details.reason === "trigger-hover" && details.event?.type === "mouseleave") preventReturnFocus = true;
      if (details.reason === "outside-press") {
        // An outside press returns focus without scrolling where the browser
        // supports preventScroll, everywhere current.
        const event = details.event;
        if (details.nested || (event && (isVirtualClick(event) || isVirtualPointerEvent(event)))) {
          preventReturnFocus = false;
        } else {
          let isPreventScrollSupported = false;
          doc.createElement("div").focus({
            get preventScroll() {
              isPreventScrollSupported = true;
              return false;
            },
          });
          preventReturnFocus = !isPreventScrollSupported;
        }
      }
      openCleanups.splice(0).forEach((cleanup) => cleanup());
      window.templ.portal.setFocusManagerState(portalNode, { ...portalNode?._templFocusState, open: false });
      // Safari may scroll to the bottom when an input inside the popup keeps
      // focus while it unmounts.
      const activeEl = t().activeElement(doc);
      if (webkit && isHTMLElement(activeEl) && isTypeableElement(activeEl) && t().contains(floating, activeEl)) activeEl.blur();
    }

    function unmount() {
      if (self.open) close();
      instances.delete(self);
      cleanups.splice(0).forEach((cleanup) => cleanup());
      clearTimeout(blurTimer);
      clearTimeout(pointerDownTimer);
      window.templ.portal.setFocusManagerState(portalNode, null);
      beforeGuard?.remove();
      afterGuard?.remove();

      const activeEl = t().activeElement(doc);
      const isFocusInsideFloatingTree = t().contains(floating, activeEl) ||
        getResolvedInsideElements().some((element) => element === activeEl || t().contains(element, activeEl)) ||
        [...instances].some((other) => isChild(other) && t().contains(other.floating, activeEl));
      const returnElement = getReturnElement();
      queueMicrotask(() => {
        const tabbableReturnElement = getFirstTabbableElement(returnElement);
        const hasExplicitReturnFocus = typeof returnFocus !== "boolean";
        // Focus that moved elsewhere after mount is respected.
        if (returnFocus && !preventReturnFocus && isHTMLElement(tabbableReturnElement) &&
          (!hasExplicitReturnFocus && tabbableReturnElement !== activeEl && activeEl !== doc.body ? isFocusInsideFloatingTree : true)) {
          tabbableReturnElement.focus({ preventScroll: true });
        }
        preventReturnFocus = false;
        clearDisconnectedPreviouslyFocusedElements();
      });
    }

    // beforeGuard is the source's beforeContentFocusGuardRef.
    return { open, close, unmount, beforeGuard };
  }

  window.templ = window.templ || {};
  window.templ.focusManager = { useFloatingFocusManager, createFocusGuard, enqueueFocus };
})();

// components/baseui/internal_backdrop.js
// Port of @base-ui/react utils/InternalBackdrop.tsx (1.6.0), the backdrop a
// modal menu's or select's positioner renders while mounted: fixed over the
// viewport, before the positioner, inert while closing, with a hole over the
// cutout (the trigger) so it stays pressable. useDismiss treats it as an
// outside element (data-base-ui-inert).
(function () {
  "use strict";

  function mount(positioner, cutout) {
    remove(positioner);
    const backdrop = document.createElement("div");
    backdrop.setAttribute("role", "presentation");
    backdrop.setAttribute("data-base-ui-inert", "");
    let clipPath = "";
    if (cutout) {
      const r = cutout.getBoundingClientRect();
      clipPath = "clip-path:polygon(0% 0%,100% 0%,100% 100%,0% 100%,0% 0%," +
        `${r.left}px ${r.top}px,${r.left}px ${r.bottom}px,${r.right}px ${r.bottom}px,` +
        `${r.right}px ${r.top}px,${r.left}px ${r.top}px)`;
    }
    backdrop.style.cssText = "position:fixed;inset:0;user-select:none;-webkit-user-select:none;" + clipPath;
    positioner.before(backdrop);
    positioner._templBackdrop = backdrop;
  }

  // inertValue(!open): the backdrop takes no input once the close started.
  function inert(positioner) {
    if (positioner._templBackdrop) positioner._templBackdrop.inert = true;
  }

  function remove(positioner) {
    positioner._templBackdrop?.remove();
    positioner._templBackdrop = null;
  }

  window.templ = window.templ || {};
  window.templ.internalBackdrop = { mount, inert, remove };
})();

// components/baseui/lifecycle.js
// Pendant of React mount and unmount. A Base UI part mounts when React renders
// it and unmounts when React removes it, and a portaled part stays mounted as
// long as the element that rendered it. Here one MutationObserver does that
// for every component: init(el) runs once when an element matching the
// selector appears, destroy(el) once when it is gone.
(function () {
  "use strict";

  const components = [];

  // A portaled subtree lives as long as its declaration site (portal owner),
  // like React unmounts a portal with the component that rendered it. An
  // owner declares one portal node: a re-render that puts a new one in its
  // place (a morph that keeps the owner) unmounts the one portaled before.
  function mounted(el) {
    if (!el.isConnected) return false;
    for (let node = el; node; node = node.parentElement) {
      const owner = node._templPortalOwner;
      if (owner && (!mounted(owner) || replaced(node, owner))) return false;
    }
    return true;
  }

  function replaced(node, owner) {
    const declared = owner.querySelector(":scope > [data-base-ui-portal]");
    return !!declared && declared !== node;
  }

  function sync(component) {
    for (const el of component.elements) {
      if (mounted(el)) continue;
      component.elements.delete(el);
      component.destroy?.(el);
    }
    for (const el of document.querySelectorAll(component.selector)) {
      if (component.elements.has(el) || !mounted(el)) continue;
      component.elements.add(el);
      component.init?.(el);
    }
  }

  // register(selector, { init, destroy }) wires every matching element that
  // is in the document now and every one that appears later.
  function register(selector, { init, destroy } = {}) {
    const component = { selector, init, destroy, elements: new Set() };
    components.push(component);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => sync(component));
    else sync(component);
  }

  new MutationObserver(() => components.forEach(sync))
    .observe(document.documentElement, { childList: true, subtree: true });

  window.templ = window.templ || {};
  window.templ.lifecycle = { register };
})();

// components/baseui/mark_others.js
// Port of @base-ui/react floating-ui-react/utils/markOthers.ts (1.6.0), itself a
// fork of aria-hidden with a conditional aria-hidden. markOthers(avoid, options)
// marks every element outside the avoided subtrees and returns the undo.
//
//   ariaHidden  sets aria-hidden="true" outside (modal popups)
//   inert       sets inert outside
//   mark        sets the data-base-ui-inert marker outside, which useDismiss
//               reads to tell elements injected after opening (default true)
//
// Counted per element, so nested popups and several open ones undo cleanly,
// and elements that were hidden before are left as they were.
(function () {
  "use strict";

  const markerName = "data-base-ui-inert";
  let counters = { inert: new WeakMap(), "aria-hidden": new WeakMap() };
  let uncontrolledElementsSets = { inert: new WeakSet(), "aria-hidden": new WeakSet() };
  let markerCounterMap = new WeakMap();
  let lockCount = 0;

  const isShadowRoot = (node) => typeof ShadowRoot !== "undefined" && node instanceof ShadowRoot;

  function unwrapHost(node) {
    if (!node) return null;
    return isShadowRoot(node) ? node.host : unwrapHost(node.parentNode);
  }

  function correctElements(parent, targets) {
    return targets.map((target) => {
      if (parent.contains(target)) return target;
      const correctedTarget = unwrapHost(target);
      if (parent.contains(correctedTarget)) return correctedTarget;
      return null;
    }).filter((x) => x != null);
  }

  function buildKeepSet(targets) {
    const keep = new Set();
    targets.forEach((target) => {
      let node = target;
      while (node && !keep.has(node)) {
        keep.add(node);
        node = node.parentNode;
      }
    });
    return keep;
  }

  function collectOutsideElements(root, keepElements, stopElements) {
    const outside = [];
    const walk = (parent) => {
      if (!parent || stopElements.has(parent)) return;
      Array.from(parent.children).forEach((node) => {
        if (node.nodeName.toLowerCase() === "script") return;
        if (keepElements.has(node)) walk(node);
        else outside.push(node);
      });
    };
    walk(root);
    return outside;
  }

  function applyAttributeToOthers(uncorrectedAvoidElements, body, ariaHidden, inert, { mark = true }) {
    let controlAttribute = null;
    if (inert) controlAttribute = "inert";
    else if (ariaHidden) controlAttribute = "aria-hidden";
    let counterMap = null;
    let uncontrolledElementsSet = null;
    const avoidElements = correctElements(body, uncorrectedAvoidElements);
    const markerTargets = mark ? collectOutsideElements(body, buildKeepSet(avoidElements), new Set(avoidElements)) : [];
    const hiddenElements = [];
    const markedElements = [];
    if (controlAttribute) {
      const map = counters[controlAttribute];
      uncontrolledElementsSet = uncontrolledElementsSets[controlAttribute];
      counterMap = map;
      const ariaLiveElements = correctElements(body, Array.from(body.querySelectorAll("[aria-live]")));
      const controlElements = avoidElements.concat(ariaLiveElements);
      const controlTargets = collectOutsideElements(body, buildKeepSet(controlElements), new Set(controlElements));
      controlTargets.forEach((node) => {
        const attr = node.getAttribute(controlAttribute);
        const alreadyHidden = attr !== null && attr !== "false";
        const counterValue = (map.get(node) || 0) + 1;
        map.set(node, counterValue);
        hiddenElements.push(node);
        if (counterValue === 1 && alreadyHidden) uncontrolledElementsSet.add(node);
        if (!alreadyHidden) node.setAttribute(controlAttribute, controlAttribute === "inert" ? "" : "true");
      });
    }
    if (mark) {
      markerTargets.forEach((node) => {
        const markerValue = (markerCounterMap.get(node) || 0) + 1;
        markerCounterMap.set(node, markerValue);
        markedElements.push(node);
        if (markerValue === 1) node.setAttribute(markerName, "");
      });
    }
    lockCount += 1;
    return () => {
      if (counterMap) {
        hiddenElements.forEach((element) => {
          const counterValue = (counterMap.get(element) || 0) - 1;
          counterMap.set(element, counterValue);
          if (!counterValue) {
            if (!uncontrolledElementsSet?.has(element) && controlAttribute) element.removeAttribute(controlAttribute);
            uncontrolledElementsSet?.delete(element);
          }
        });
      }
      if (mark) {
        markedElements.forEach((element) => {
          const markerValue = (markerCounterMap.get(element) || 0) - 1;
          markerCounterMap.set(element, markerValue);
          if (!markerValue) element.removeAttribute(markerName);
        });
      }
      lockCount -= 1;
      if (!lockCount) {
        counters = { inert: new WeakMap(), "aria-hidden": new WeakMap() };
        uncontrolledElementsSets = { inert: new WeakSet(), "aria-hidden": new WeakSet() };
        markerCounterMap = new WeakMap();
      }
    };
  }

  function markOthers(avoidElements, options = {}) {
    const { ariaHidden = false, inert = false, mark = true } = options;
    const body = avoidElements[0].ownerDocument.body;
    return applyAttributeToOthers(avoidElements, body, ariaHidden, inert, { mark });
  }

  window.templ = window.templ || {};
  window.templ.markOthers = markOthers;
})();

// components/baseui/menu.js
// Port of what @base-ui/react menu (1.6.0) shares between shadcn's dropdown
// menu and context menu: MenuRoot's list navigation and typeahead,
// MenuPositioner's internal backdrop, MenuPopup's state attributes, the items
// (useMenuItem with useButton), groups, and SubmenuRoot with
// SubmenuTrigger. A component script creates its menu from its slot names and
// keeps its own trigger and root open: MenuTrigger for the dropdown menu,
// ContextMenu.Trigger for the context menu.
//
// A menu's element is its positioner (no slot upstream) around the
// [data-slot=<slot>-content] popup, inside the portal node. A submenu is its
// trigger: SubmenuRoot renders no element, the trigger links its popup in
// data-templ-controls.
(function () {
  "use strict";

  const ITEM_SELECTOR = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';

  // MenuSubmenuTrigger's defaults: hover opens after 100 ms at rest, the
  // close has no delay.
  const SUBMENU_DELAY = 100;
  const SUBMENU_CLOSE_DELAY = 0;

  // config: slot ("dropdown-menu"), event (the custom event prefix,
  // "dropdownmenu"), subPositioning (the submenu's MenuPositioner props),
  // onItemPress(positioner, event) closes the root menu.
  function create(config) {
    const { slot, event: eventPrefix, subPositioning, onItemPress } = config;
    const POPUP = '[data-slot="' + slot + '-content"]';
    const SUB_TRIGGER = '[data-slot="' + slot + '-sub-trigger"]';
    const SUB_CONTENT = '[data-slot="' + slot + '-sub-content"]';
    const GROUP = '[data-slot="' + slot + '-group"], [data-slot="' + slot + '-radio-group"]';
    const LABEL = '[data-slot="' + slot + '-label"]';

    // ----- parts ---------------------------------------------------------------

    function isPositioner(el) {
      return !!el?.querySelector?.(":scope > " + POPUP);
    }

    function popupFor(positioner) {
      return positioner.querySelector(":scope > " + POPUP);
    }

    // The root positioner of a popup id, or null.
    function positionerById(id) {
      const popup = id && document.getElementById(id);
      return popup?.matches(POPUP) && isPositioner(popup.parentElement) ? popup.parentElement : null;
    }

    function allPositioners() {
      return [...document.querySelectorAll(POPUP)].map((p) => p.parentElement).filter(isPositioner);
    }

    // The root positioner of the menu an element sits in, portaled submenus
    // included.
    function positionerOf(target) {
      for (let node = target; node; node = window.templ.portal.treeParent(node)) {
        if (node.matches?.(POPUP) && isPositioner(node.parentElement)) return node.parentElement;
      }
      return null;
    }

    function isOpen(positioner) {
      return !!positioner && positioner.hasAttribute("data-open");
    }

    // The positioner's parent is the portal node, which moves to <body> on
    // open and is unmounted while the menu is (MenuPortal).
    function portalNodeOf(positioner) {
      return positioner.parentElement;
    }

    // An explicit Portal part (shadcn's <slot>-portal) around a submenu's
    // content mounts with it, the content's own portal node inside it.
    function outerPortalOf(positioner) {
      if (positioner._templOuterPortal === undefined) {
        const outer = portalNodeOf(positioner).parentElement
          ?.closest('[data-slot="' + slot + '-portal"], ' + SUB_CONTENT + ", " + POPUP);
        positioner._templOuterPortal = outer?.matches('[data-slot="' + slot + '-portal"]') ? outer : null;
      }
      return positioner._templOuterPortal;
    }

    function mountPortal(positioner) {
      // Base UI mounts the popup fresh on every open: no tab order the portal
      // saved from the previous one (FloatingPortal's disableFocusInside).
      positioner.querySelectorAll("[data-tabindex]").forEach((el) => el.removeAttribute("data-tabindex"));
      const outer = outerPortalOf(positioner);
      if (outer) {
        window.templ.portal.render(outer);
        outer.hidden = false;
      }
      const node = portalNodeOf(positioner);
      window.templ.portal.render(node);
      node.hidden = false;
      positioner.hidden = false;
    }

    function unmountPortal(positioner) {
      positioner.hidden = true;
      portalNodeOf(positioner).hidden = true;
      const outer = outerPortalOf(positioner);
      if (outer) outer.hidden = true;
    }

    // ----- state attributes -----------------------------------------------------

    // MenuRoot's instantType, rendered as data-instant on the positioner and
    // the popup: "click" for a press without a pointer (a keyboard click or a
    // context menu key), "dismiss" for Escape, none otherwise.
    function setInstant(positioner, popup, details) {
      const { reason, event, open } = details || {};
      let instant = null;
      if ((reason === "trigger-press" || reason === "item-press") && event?.detail === 0 && event.isTrusted) {
        instant = "click";
      } else if (!open && (reason === "escape-key" || reason == null)) {
        instant = "dismiss";
      }
      [positioner, popup].forEach((el) => {
        if (instant) el.setAttribute("data-instant", instant);
        else el.removeAttribute("data-instant");
      });
    }

    // MenuPositioner's InternalBackdrop while a modal menu is mounted, with a
    // hole over the cutout (the dropdown trigger).
    function mountBackdrop(positioner, cutout) {
      window.templ.internalBackdrop.mount(positioner, cutout);
    }

    // CheckboxItemIndicator and RadioItemIndicator, inside shadcn's
    // indicator span. It renders the item's state and mounts while checked.
    function indicatorOf(item) {
      return item.querySelector(":scope > span > span[aria-hidden]");
    }

    function setChecked(item, checked) {
      item.toggleAttribute("data-checked", checked);
      item.toggleAttribute("data-unchecked", !checked);
      item.setAttribute("aria-checked", checked ? "true" : "false");
      const indicator = indicatorOf(item);
      if (indicator) indicator.hidden = !checked;
    }

    // Base UI renders an id on every item, label and submenu trigger, and
    // a group names its label.
    function wireIds(popup) {
      let n = 0;
      popup.querySelectorAll(ITEM_SELECTOR + ", " + LABEL).forEach((el) => {
        if (!el.id) el.id = popup.id + "-" + ++n;
      });
      popup.querySelectorAll(GROUP).forEach((group) => {
        const label = [...group.querySelectorAll(LABEL)].find((l) => l.closest(GROUP) === group);
        if (label && !group.hasAttribute("aria-labelledby")) group.setAttribute("aria-labelledby", label.id);
      });
    }

    // ----- list navigation and typeahead ---------------------------------------

    // The menu an item belongs to: the root popup or a submenu's popup.
    function containerOf(el) {
      return el.closest(SUB_CONTENT + ", " + POPUP);
    }

    // The menu's list, disabled items included (Base UI's menus pass an empty
    // disabledIndices, so disabled items are highlighted too).
    function itemsIn(popup) {
      return [...popup.querySelectorAll(ITEM_SELECTOR)].filter((item) => containerOf(item) === popup);
    }

    // The item's highlight, with the roving tabindex of useMenuItemCommonProps.
    // A submenu trigger also stays in the tab order while its submenu is open.
    function highlight(popup, index) {
      popup._templActiveIndex = index;
      itemsIn(popup).forEach((item, i) => {
        item.toggleAttribute("data-highlighted", i === index);
        indicatorOf(item)?.toggleAttribute("data-highlighted", i === index);
        item.tabIndex = i === index || isOpenSubTrigger(item) ? 0 : -1;
      });
    }

    function isOpenSubTrigger(item) {
      return item.matches(SUB_TRIGGER) && item.getAttribute("aria-expanded") === "true";
    }

    // MenuSubmenuTrigger's onBlur: focus that leaves it, into its submenu too,
    // clears the parent menu's highlight.
    function onSubTriggerBlur(event) {
      const trigger = event.currentTarget;
      if (trigger.hasAttribute("data-highlighted")) highlight(containerOf(trigger), null);
    }

    function setSubTriggerOpen(trigger, open) {
      trigger.setAttribute("aria-expanded", open ? "true" : "false");
      trigger.toggleAttribute("data-popup-open", open);
      // SubmenuTrigger renders aria-controls while its submenu is open.
      if (open) trigger.setAttribute("aria-controls", trigger.getAttribute("data-templ-controls"));
      else trigger.removeAttribute("aria-controls");
      trigger.tabIndex = open || trigger.hasAttribute("data-highlighted") ? 0 : -1;
    }

    // MenuRoot's useListNavigation and useTypeahead for one menu popup.
    // options are the root's: { nested, parentOrientation, openOnArrowKeyDown }.
    function startListNavigation(popup, reference, isPopupOpen, onOpenChange, options) {
      const items = () => itemsIn(popup);
      const activeIndex = () => popup._templActiveIndex ?? null;
      popup._templNav = window.templ.listNavigation.useListNavigation({
        floating: popup,
        reference,
        items,
        activeIndex,
        onNavigate: (index) => highlight(popup, index),
        onOpenChange,
        isOpen: isPopupOpen,
        loopFocus: true,
        disabledIndices: [],
        // MenuRoot's rtl: useDirection.
        rtl: window.templ.direction.useDirection(popup) === "rtl",
        ...options,
      });
      popup._templTypeahead = window.templ.typeahead.useTypeahead({
        elements: [reference, popup],
        labels: () => items().map((item) => item.textContent.trim()),
        items,
        activeIndex,
        isOpen: isPopupOpen,
        onMatch(index) {
          if (!isPopupOpen() || index === activeIndex()) return;
          highlight(popup, index);
          popup._templNav.sync();
        },
        resetMs: 500,
      });
    }

    function stopListNavigation(popup) {
      popup._templNav?.cleanup();
      popup._templTypeahead?.cleanup();
      popup._templNav = null;
      popup._templTypeahead = null;
    }

    // ----- root ------------------------------------------------------------------

    // What every root open does once positioned: the enter transition, the
    // list navigation and the submenus' declared state.
    function afterRootOpen(positioner, details) {
      const popup = popupFor(positioner);
      setInstant(positioner, popup, { ...details, open: true });
      window.templ.transition.open({ positioner, parts: [popup] });
      popup._templNav?.open();
      popup._templTypeahead?.reset();
      syncSubState(positioner);
    }

    // What every root close does: submenus close at once, the backdrop goes
    // inert, the exit transition runs, then the menu unmounts (its focus
    // manager returns focus then, through onUnmount).
    function closeRoot(positioner, details, onUnmount) {
      const popup = popupFor(positioner);
      popup._templAllowMouseEnter = false;
      popup._templNav?.close();
      popup._templTypeahead?.reset();
      setInstant(positioner, popup, { ...details, open: false });
      positioner._templSubs?.forEach(closeSubNow);
      window.templ.internalBackdrop.inert(positioner);
      window.templ.transition.close({ positioner, parts: [popup] }, popup, () => {
        onUnmount();
        window.templ.internalBackdrop.remove(positioner);
        unmountPortal(positioner);
      });
    }

    // Every submenu of the tree, collected before they portal.
    function initRoot(positioner) {
      const popup = popupFor(positioner);
      wireIds(popup);
      positioner._templSubs = [...popup.querySelectorAll(SUB_TRIGGER)];
      positioner._templSubs.forEach(initSub);
    }

    function destroyRoot(positioner) {
      stopListNavigation(popupFor(positioner));
      positioner._templSubs?.forEach(destroySub);
      window.templ.internalBackdrop.remove(positioner);
      window.templ.portal.remove(portalNodeOf(positioner));
    }

    // ----- submenus -------------------------------------------------------------

    // A submenu is its trigger. The popup portals on open, so the link is kept
    // from the declaration.
    function subContentOf(sub) {
      if (!sub._templSubContent) {
        const popup = document.getElementById(sub.getAttribute("data-templ-controls") || "");
        if (popup?.matches(SUB_CONTENT)) {
          sub._templSubContent = popup;
          popup._templSub = sub;
        }
      }
      return sub._templSubContent || null;
    }

    // The store's open state, set when the change is requested.
    function isSubOpen(sub) {
      return !!sub._templIsOpen;
    }

    // The parent menu's popup: the root popup or a submenu's popup.
    function parentPopupOf(sub) {
      return containerOf(sub);
    }

    // The subs whose parent menu is this popup.
    function childSubsOf(popup, all) {
      return all.filter((sub) => parentPopupOf(sub) === popup);
    }

    function subsOfTree(sub) {
      return positionerOf(sub)?._templSubs || [];
    }

    // A submenu's MenuRoot: list navigation nested in its parent menu, the
    // trigger's useClick and useHoverReferenceInteraction, the popup's
    // useHoverFloatingInteraction.
    function initSub(sub) {
      const content = subContentOf(sub);
      if (!content) return;
      const positioner = content.parentElement;
      sub.addEventListener("blur", onSubTriggerBlur);
      startListNavigation(content, sub, () => isSubOpen(sub),
        (open) => requestSubOpenChange(sub, open), { nested: true, parentOrientation: "vertical" });
      const hover = window.templ.hover;
      const disabled = () => sub.getAttribute("aria-disabled") === "true";
      // hoverEnabled of the submenu's store: off after the pointer moved in its
      // popup or one of its own submenus opened, on again once it closes.
      const hoverEnabled = () => sub._templHoverEnabled !== false;
      sub._templHover = hover.createHoverInteraction({
        isOpen: () => isSubOpen(sub),
        onOpenChange: (open, reason, event) => requestSubOpenChange(sub, open, { reason, event }),
        openEventType: () => sub._templOpenEventType ?? null,
        domReference: () => sub,
        floating: () => (positioner.hidden ? null : positioner),
        placement: () => positioner.getAttribute("data-side") || "right",
        triggers: () => [sub],
        // The scope Base UI resolves for a submenu: the parent menu's popup,
        // through its data-rootownerid.
        parentFloating: () => parentPopupOf(sub),
      });
      sub._templCleanups = [
        window.templ.click.useClick(sub, {
          event: "mousedown",
          toggle: false,
          ignoreMouse: true,
          stickIfOpen: false,
          isOpen: () => isSubOpen(sub),
          openEventType: () => sub._templOpenEventType ?? null,
          onOpenChange(nextOpen, event) {
            if (!disabled()) requestSubOpenChange(sub, nextOpen, { reason: "trigger-press", event });
          },
        }),
        hover.useHoverReferenceInteraction(sub, sub._templHover, {
          enabled: () => hoverEnabled() && !disabled(),
          handleClose: hover.safePolygon({ blockPointerEvents: true }),
          mouseOnly: true,
          move: true,
          restMs: SUBMENU_DELAY,
          delay: { open: SUBMENU_DELAY, close: SUBMENU_CLOSE_DELAY },
          // The menu opened under a resting pointer: no submenu opens until it moves.
          shouldOpen: () => parentPopupOf(sub)?._templAllowMouseEnter === true,
          isClosing: () => window.templ.transition.isEnding(content),
        }),
        hover.useHoverFloatingInteraction(sub._templHover, { enabled: hoverEnabled, closeDelay: SUBMENU_CLOSE_DELAY }),
      ];
    }

    function destroySub(sub) {
      const content = subContentOf(sub);
      if (!content) return;
      sub.removeEventListener("blur", onSubTriggerBlur);
      closeSubNow(sub);
      sub._templCleanups?.forEach((cleanup) => cleanup());
      sub._templCleanups = null;
      sub._templHover?.dispose();
      sub._templHover = null;
      stopListNavigation(content);
    }

    // The submenu's MenuPopup focus manager: non modal, no initial focus, focus
    // returns to the submenu trigger.
    function startSubFocusManager(sub) {
      const content = subContentOf(sub);
      if (content._templFocus) {
        content._templFocus.open();
        return;
      }
      content._templFocus = window.templ.focusManager.useFloatingFocusManager({
        floating: content.parentElement,
        reference: sub,
        modal: false,
        initialFocus: false,
        restoreFocus: true,
        previousFocusableElement: sub,
        onOpenChange: (open, reason, event) => requestSubOpenChange(sub, open, { reason, event }),
      });
    }

    function stopSubFocusManager(content) {
      content._templFocus?.unmount();
      content._templFocus = null;
    }

    function stopSubPositioning(content) {
      content._templPositionCleanup?.();
      content._templPositionCleanup = null;
    }

    function openSub(sub, details = {}) {
      const content = subContentOf(sub);
      if (!content) return;
      const positioner = content.parentElement;
      sub._templIsOpen = true;
      sub._templOpenEventType = details.event?.type ?? null;
      mountPortal(positioner);
      // The submenu's MenuRoot useDismiss: Escape closes only the submenu
      // (closeParentOnEsc is false).
      content._templDismiss ??= window.templ.dismiss.useDismiss({
        floating: positioner,
        reference: sub,
        onOpenChange: (open, reason, event) => requestSubOpenChange(sub, open, { reason, event }),
      });
      startSubFocusManager(sub);
      sub._templHover?.openChange(true, details.reason);
      stopSubPositioning(content);
      const positioning = window.templ.anchorPositioning.useAnchorPositioning({
        anchor: sub,
        positioner,
        parts: [positioner, content],
        ...subPositioning,
      });
      content._templPositionCleanup = positioning.cleanup;
      positioning.positioned.then(() => {
        if (positioner.hidden) return; // closed meanwhile
        setInstant(positioner, content, { ...details, open: true });
        window.templ.transition.open({ positioner, parts: [content] });
        setSubTriggerOpen(sub, true);
        content._templNav?.open();
        content._templTypeahead?.reset();
      });
    }

    // The store's reset when a submenu closes: hover on again, no pointer move
    // seen in its popup yet.
    function resetSubState(sub, content) {
      sub._templIsOpen = false;
      sub._templOpenEventType = null;
      sub._templHoverEnabled = true;
      content._templAllowMouseEnter = false;
    }

    // Closes with the exit animation. details { reason, event } of the close,
    // for the focus manager and the hover interaction.
    function closeSub(sub, details = {}) {
      const content = subContentOf(sub);
      if (!content) return;
      const positioner = content.parentElement;
      resetSubState(sub, content);
      sub._templHover?.openChange(false, details.reason);
      content._templDismiss?.();
      content._templDismiss = null;
      content._templFocus?.close(details);
      content._templNav?.close();
      content._templTypeahead?.reset();
      setInstant(positioner, content, { ...details, open: false });
      window.templ.transition.close({ positioner, parts: [content] }, content, () => {
        stopSubPositioning(content);
        stopSubFocusManager(content);
        unmountPortal(positioner);
      });
      setSubTriggerOpen(sub, false);
    }

    // Closes immediately (used when the whole menu goes away).
    function closeSubNow(sub) {
      const content = subContentOf(sub);
      if (!content) return;
      const positioner = content.parentElement;
      const wasOpen = isSubOpen(sub);
      resetSubState(sub, content);
      if (wasOpen) sub._templHover?.openChange(false);
      stopSubPositioning(content);
      content._templDismiss?.();
      content._templDismiss = null;
      content._templNav?.close();
      stopSubFocusManager(content);
      unmountPortal(positioner);
      window.templ.transition.reset({ positioner, parts: [content] }, false);
      setSubTriggerOpen(sub, false);
    }

    function requestSubOpenChange(sub, nextOpen, details = {}) {
      const content = subContentOf(sub);
      if (!content || isSubOpen(sub) === nextOpen) return false;
      const accepted = sub.dispatchEvent(
        new CustomEvent(eventPrefix + "-sub-open-change", {
          bubbles: true,
          cancelable: true,
          detail: { open: nextOpen },
        }),
      );
      // Controlled: the Base UI open prop on the SubmenuRoot, the owner commits.
      if (!accepted || content.parentElement.hasAttribute("data-templ-open")) return false;
      sub._templSubOpen = nextOpen;
      const all = subsOfTree(sub);
      const parentPopup = parentPopupOf(sub);
      if (nextOpen) {
        // MenuPositioner's menuopenchange: the parent menu stops closing on
        // hover, a sibling submenu closes.
        if (parentPopup?._templSub) parentPopup._templSub._templHoverEnabled = false;
        childSubsOf(parentPopup, all).forEach((other) => {
          if (other !== sub) requestSubOpenChange(other, false, { reason: "sibling-open" });
        });
        openSub(sub, details);
      } else {
        // A submenu closes with its parent.
        childSubsOf(content, all).forEach((child) => requestSubOpenChange(child, false, details));
        closeSub(sub, details);
      }
      return true;
    }

    function syncSubState(positioner) {
      positioner._templSubs?.forEach((sub) => {
        const content = subContentOf(sub);
        if (!content) return;
        const subPositioner = content.parentElement;
        // Last requested state, else the server's open or defaultOpen.
        const shouldOpen = sub._templSubOpen ?? (
          subPositioner.getAttribute("data-templ-open") === "true" ||
          subPositioner.hasAttribute("data-templ-default-open"));
        if (shouldOpen && !isSubOpen(sub)) openSub(sub);
        else if (!shouldOpen && isSubOpen(sub)) closeSubNow(sub);
      });
    }

    // ----- events -----------------------------------------------------------------

    // The popup's onMouseMove and onClick in MenuRoot, and the items'
    // itemhover: a pointer move allows hover opening in that menu, turns off
    // the hover close of a submenu, and a move over another item of the parent
    // menu closes the open submenu there.
    function menuPopupOf(target) {
      const popup = target.closest?.(SUB_CONTENT + ", " + POPUP);
      if (!popup) return null;
      return popup.matches(SUB_CONTENT) || isPositioner(popup.parentElement) ? popup : null;
    }

    document.addEventListener("mousemove", (e) => {
      if (!(e.target instanceof Element)) return;
      const popup = menuPopupOf(e.target);
      if (!popup) return;
      popup._templAllowMouseEnter = true;
      if (popup._templSub) popup._templSub._templHoverEnabled = false;
      const item = e.target.closest(ITEM_SELECTOR);
      if (!item || containerOf(item) !== popup) return;
      childSubsOf(popup, positionerOf(popup)?._templSubs || []).forEach((sub) => {
        if (isSubOpen(sub) && sub !== item) {
          requestSubOpenChange(sub, false, { reason: "sibling-open", event: e });
        }
      });
    });

    function isDisabled(item) {
      return item.getAttribute("aria-disabled") === "true";
    }

    // useButton on a non native item: Enter clicks on keydown, Space too
    // (a composite item), unless typeahead took the Space. A link item clicks
    // natively on Enter.
    document.addEventListener("keydown", (e) => {
      const item = e.target;
      if (!(item instanceof Element) || !item.matches(ITEM_SELECTOR) || !menuPopupOf(item)) return;
      if (item.matches(SUB_TRIGGER) || isDisabled(item)) return;
      if (e.key === " ") {
        if (e.defaultPrevented) return;
        e.preventDefault();
        item.click();
      } else if (e.key === "Enter" && item.tagName !== "A") {
        e.preventDefault();
        item.click();
      }
    });

    document.addEventListener("click", (e) => {
      if (!(e.target instanceof Element)) return;
      const popup = menuPopupOf(e.target);
      if (!popup) return;
      if (popup._templSub) popup._templSub._templHoverEnabled = false;

      // Checkbox items toggle and keep the menu open.
      const checkbox = e.target.closest('[data-slot="' + slot + '-checkbox-item"]');
      if (checkbox) {
        if (isDisabled(checkbox)) return;
        const on = checkbox.hasAttribute("data-checked");
        const accepted = checkbox.dispatchEvent(new CustomEvent(eventPrefix + "-checked-change", {
          bubbles: true,
          cancelable: true,
          detail: { checked: !on },
        }));
        if (accepted && !checkbox.hasAttribute("data-templ-checked")) setChecked(checkbox, !on);
        return;
      }

      // Radio items select within their group and keep the menu open.
      const radio = e.target.closest('[data-slot="' + slot + '-radio-item"]');
      if (radio) {
        if (isDisabled(radio)) return;
        const group = radio.closest('[data-slot="' + slot + '-radio-group"]');
        const accepted = (group || radio).dispatchEvent(new CustomEvent(eventPrefix + "-value-change", {
          bubbles: true,
          cancelable: true,
          detail: { value: radio.getAttribute("data-templ-value") },
        }));
        if (accepted && group && !group.hasAttribute("data-templ-value")) {
          group.querySelectorAll('[data-slot="' + slot + '-radio-item"]').forEach((r) => setChecked(r, false));
          setChecked(radio, true);
        }
        return;
      }

      // An item press closes the whole menu (closeOnClick).
      const item = e.target.closest('[data-slot="' + slot + '-item"]');
      if (item && !isDisabled(item) && item.getAttribute("data-templ-close-on-click") !== "false") {
        const positioner = positionerOf(item);
        if (positioner) onItemPress(positioner, e);
      }
    });

    return {
      POPUP,
      SUB_TRIGGER,
      isPositioner,
      popupFor,
      positionerById,
      allPositioners,
      positionerOf,
      isOpen,
      mountPortal,
      mountBackdrop,
      startListNavigation,
      stopListNavigation,
      afterRootOpen,
      closeRoot,
      closeSubs: (positioner) => positioner._templSubs?.forEach(closeSubNow),
      initRoot,
      destroyRoot,
    };
  }

  window.templ = window.templ || {};
  window.templ.menu = { create };
})();

// components/baseui/menu_root.js
// Port of @base-ui/react menu (1.6.0) MenuRoot with MenuTrigger for a root
// menu, on top of menu.js: what shadcn's dropdown menu and the menus of
// shadcn's menubar share. A root menu opens from its trigger, positions
// against it, traps focus non modally, and is modal (internal backdrop and
// scroll lock) unless its parent says otherwise. The menubar passes its parent
// part: the cutout of the backdrop, the click and focus behavior of a
// MenuTrigger in a menubar, the open change it tracks for hasSubmenuOpen.
//
//   const root = window.templ.menuRoot.create({
//     slot, event, trigger,     the slot prefix, the event prefix, the trigger selector
//     subPositioning,           shadcn's <slot>-sub-content positioner props
//     parent,                   optional menubar part, see below
//   })
//
// parent: {
//   cutout(trigger)                          the backdrop's hole
//   focusGuards                              false: no MenuTrigger focus guards
//   clickEvent(trigger, isOpenedByTrigger)   useClick's event
//   listNavigation                           extra useListNavigation options
//   instant(reason)                          MenuRoot's instantType for the reason, or undefined
//   onOpenChange(content, open, details)     after a change was applied
//   keydown(event)                           the popup's keyboardEventRelay
//   rootId(trigger)                          rendered as the popup's data-rootownerid
// }
(function () {
  "use strict";

  function create(config) {
    const { slot, event: eventPrefix, trigger: TRIGGER, subPositioning, parent = null } = config;

    const menu = window.templ.menu.create({
      slot,
      event: eventPrefix,
      subPositioning,
      onItemPress: (content, event) => requestOpenChange(content, false, { reason: "item-press", event }),
    });

    // The id is the popup's, like Base UI's.
    function triggerFor(content) {
      return document.querySelector('[data-templ-controls="' + menu.popupFor(content).id + '"]');
    }

    function contentFor(trigger) {
      return menu.positionerById(trigger.getAttribute("data-templ-controls"));
    }

    // The root trigger an event target sits in, if any.
    function triggerOf(target) {
      const trigger = target.closest && target.closest(TRIGGER);
      return trigger && !trigger.matches(menu.SUB_TRIGGER) && contentFor(trigger) ? trigger : null;
    }

    // MenuPositioner: useAnchorPositioning with the menu collision avoidance,
    // while the menu is mounted. It keeps the menu attached to its trigger
    // while ancestors move, resize, scroll or shift layout.
    function startAutoPositioning(content, trigger) {
      stopAutoPositioning(content);
      const positioning = window.templ.anchorPositioning.useAnchorPositioning({
        anchor: trigger,
        positioner: content,
        parts: [content, menu.popupFor(content)],
        // Read at open, like Base UI reads its side prop on render; a block that
        // switches side per viewport updates data-templ-side itself.
        side: content.getAttribute("data-templ-side") || "bottom",
        align: content.getAttribute("data-templ-align") || "start",
        sideOffset: parseFloat(content.getAttribute("data-templ-side-offset")) || 0,
        alignOffset: parseFloat(content.getAttribute("data-templ-align-offset")) || 0,
        collisionAvoidance: { fallbackAxisSide: "none" },
      });
      content._templPositionCleanup = positioning.cleanup;
      return positioning.positioned;
    }

    function stopAutoPositioning(content) {
      content._templPositionCleanup?.();
      content._templPositionCleanup = null;
    }

    // MenuPopup's FloatingFocusManager: non modal, with MenuTrigger's focus
    // guards around the trigger while it is open (not in a menubar, where the
    // trigger is a composite item).
    function startFocusManager(content, trigger) {
      if (content._templFocus) {
        content._templFocus.open(content._templOpenMethod === "programmatic" ? null : content._templOpenMethod);
        return;
      }
      const onOpenChange = (open, reason, event) => requestOpenChange(content, open, { reason, event });
      if (!parent || parent.focusGuards !== false) {
        content._templTriggerGuards = window.templ.triggerFocusGuards.attach(trigger, {
          positioner: content,
          beforeContentFocusGuard: () => content._templFocus?.beforeGuard,
          onClose: (event) => onOpenChange(false, "focus-out", event),
        });
      }
      content._templFocus = window.templ.focusManager.useFloatingFocusManager({
        floating: content,
        reference: trigger,
        modal: false,
        openInteractionType: content._templOpenMethod === "programmatic" ? null : content._templOpenMethod,
        restoreFocus: true,
        previousFocusableElement: trigger,
        nextFocusableElement: content._templTriggerGuards?.focusTarget,
        onOpenChange,
      });
    }

    function stopFocusManager(content) {
      content._templFocus?.unmount();
      content._templFocus = null;
      content._templTriggerGuards?.remove();
      content._templTriggerGuards = null;
    }

    // MenuRoot's instantType in a menubar ("group" for a switch between its
    // menus), rendered after menu.js' own on the positioner and the popup.
    function applyParentInstant(content, details) {
      const instant = parent?.instant?.(details.reason);
      if (!instant) return;
      content.setAttribute("data-instant", instant);
      menu.popupFor(content).setAttribute("data-instant", instant);
    }

    // details { reason, event } of the open.
    function open(content, trigger, details = {}) {
      menu.allPositioners().forEach((c) => {
        if (c !== content) close(c, parent ? { reason: "sibling-open" } : {});
      });
      content._templOpenMethod = trigger._templOpenMethod || "programmatic";
      content._templOpenReason = details.reason;
      menu.mountPortal(content);
      // A modal menu (Base UI's default) renders the internal backdrop with a
      // hole over the trigger, or over the whole menubar.
      menu.mountBackdrop(content, parent?.cutout?.(trigger) ?? trigger);
      // MenuTrigger renders aria-controls while the popup is open
      // (triggerPopupId).
      trigger.setAttribute("aria-controls", menu.popupFor(content).id);
      const rootId = parent?.rootId?.(trigger);
      if (rootId) menu.popupFor(content).setAttribute("data-rootownerid", rootId);
      content._templDismiss ??= window.templ.dismiss.useDismiss({
        floating: content,
        reference: trigger,
        onOpenChange: (open, reason, event) => requestOpenChange(content, open, { reason, event }),
      });
      startFocusManager(content, trigger);
      parent?.onOpenChange?.(content, true, details);

      // Positioned first, then the enter animation plays in place.
      const finish = () => {
        if (content.hidden || !content.isConnected) return;
        // useAnchoredPopupScrollLock for the modal menu, measured on the
        // positioned popup for touch opens; a menu opened by hover locks none.
        content._templReleaseScroll?.();
        content._templReleaseScroll = window.templ.scrollLock.anchoredPopup(
          details.reason !== "trigger-hover", content._templOpenMethod === "touch", content, trigger,
        );
        trigger.setAttribute("aria-expanded", "true");
        trigger.setAttribute("data-popup-open", "");
        trigger.setAttribute("data-pressed", "");
        menu.afterRootOpen(content, details);
        applyParentInstant(content, details);
      };
      startAutoPositioning(content, trigger).then(finish, finish);
    }

    // details { reason, event } of the close, for the focus manager.
    function close(content, details = {}) {
      if (content.hidden) return;
      content._templDismiss?.();
      content._templDismiss = null;
      content._templFocus?.close(details);
      const trigger = triggerFor(content);
      if (trigger) {
        trigger.removeAttribute("aria-controls");
        trigger.setAttribute("aria-expanded", "false");
        trigger.removeAttribute("data-popup-open");
        trigger.removeAttribute("data-pressed");
      }
      // Positioned until it unmounts, like Base UI. Unmounting the focus
      // manager returns focus.
      menu.closeRoot(content, details, () => {
        stopAutoPositioning(content);
        stopFocusManager(content);
      });
      applyParentInstant(content, details);
      content._templReleaseScroll?.();
      content._templReleaseScroll = null;
      parent?.onOpenChange?.(content, false, details);
    }

    function requestOpenChange(content, nextOpen, details = {}) {
      if (!content || menu.isOpen(content) === nextOpen) return false;
      const accepted = content.dispatchEvent(
        new CustomEvent(eventPrefix + "-open-change", {
          bubbles: true,
          cancelable: true,
          detail: { open: nextOpen },
        }),
      );
      if (!accepted || content.hasAttribute("data-templ-open")) return false;
      const trigger = triggerFor(content);
      if (nextOpen && trigger) open(content, trigger, details);
      else if (!nextOpen) close(content, details);
      return true;
    }

    // MenuTrigger's onMouseMove: hover opening of submenus starts once the
    // pointer moved.
    document.addEventListener("mousemove", (e) => {
      if (!(e.target instanceof Element)) return;
      const trigger = triggerOf(e.target);
      const popup = trigger && menu.popupFor(contentFor(trigger));
      if (popup) popup._templAllowMouseEnter = true;
    });

    // MenuTrigger's useClick: a mouse or touch press opens on mousedown, one
    // frame later, Enter and Space arrive as the click a native button fires.
    // In a menubar the trigger of the open menu closes it on click.
    function listenForClick(content, trigger) {
      const options = {
        isOpen: () => menu.isOpen(content),
        onOpenChange(nextOpen, event, pointerType) {
          if (trigger.disabled || trigger.getAttribute("aria-disabled") === "true") return;
          trigger._templOpenMethod = pointerType || "keyboard";
          requestOpenChange(content, nextOpen, { reason: "trigger-press", event });
        },
      };
      if (!parent) return window.templ.click.useClick(trigger, { ...options, event: "mousedown" });
      // useClick's event follows isOpenedByThisTrigger: re-created on change.
      let cleanup = null;
      let event = null;
      const sync = () => {
        const next = parent.clickEvent(trigger, menu.isOpen(content));
        if (next === event) return;
        cleanup?.();
        event = next;
        cleanup = window.templ.click.useClick(trigger, { ...options, event, stickIfOpen: false });
      };
      sync();
      content._templSyncClick = sync;
      return () => cleanup?.();
    }

    // A content unmounts with its portal owner: a portaled one is removed from
    // <body> then.
    window.templ.lifecycle.register(menu.POPUP, {
      init(popup) {
        const content = popup.parentElement;
        const trigger = menu.isPositioner(content) && triggerFor(content);
        if (!trigger) return;
        content._templClickCleanup = listenForClick(content, trigger);
        menu.startListNavigation(popup, trigger, () => menu.isOpen(content), (open, reason, event) => {
          if (trigger.disabled || trigger.getAttribute("aria-disabled") === "true") return;
          if (open) trigger._templOpenMethod = "keyboard";
          requestOpenChange(content, open, { reason, event });
        }, parent?.listNavigation);
        if (parent?.keydown) popup.addEventListener("keydown", parent.keydown);
        menu.initRoot(content);
        // Server-side open state (Base UI open or defaultOpen).
        if (content.getAttribute("data-templ-open") === "true" || content.hasAttribute("data-templ-default-open")) {
          open(content, trigger);
        }
      },
      destroy(popup) {
        const content = popup.parentElement;
        if (!menu.isPositioner(content)) return;
        content._templClickCleanup?.();
        if (parent?.keydown) popup.removeEventListener("keydown", parent.keydown);
        stopAutoPositioning(content);
        content._templReleaseScroll?.();
        content._templReleaseScroll = null;
        content._templDismiss?.();
        stopFocusManager(content);
        menu.destroyRoot(content);
      },
    });

    return { menu, triggerFor, contentFor, requestOpenChange, open, close, isOpen: menu.isOpen };
  }

  window.templ = window.templ || {};
  window.templ.menuRoot = { create };
})();

// components/baseui/portal.js
// Port of @base-ui/react floating-ui-react/components/FloatingPortal.tsx (1.6.0).
//
// render(node) moves a [data-base-ui-portal] node to its container while its
// component stays where it was declared. That declaration site is the portal
// owner, and lifecycle.js unmounts the portaled subtree once the owner leaves
// the document. The container is the portal node of an enclosing portal, or
// <body> (useFloatingPortalNode). remove(node) unmounts it with its guards.
//
// setFocusManagerState(node, state) is the source's portal context: a non
// modal focus manager inside the node gets the outside guards at the
// declaration site, which move Tab between the trigger and the portaled
// content, and the node's tabbables are taken out of the tab order while
// focus is outside of it.
(function () {
  "use strict";

  let uid = 0;
  const t = () => window.templ.tabbable;

  // The React tree pendant: the parent of a portal node is where it was
  // declared, of every other node its DOM parent.
  function treeParent(node) {
    return node._templPortalOwner || node.parentNode;
  }

  function containerFor(node) {
    return node._templPortalOwner?.closest("[data-base-ui-portal]") || document.body;
  }

  // Appends on every open, so paint order follows open order like the
  // portal nodes React creates on mount. A portal declared right inside its
  // container's node (a Portal part around a submenu) comes before its own
  // outside guards there, as upstream renders it. target is createPortal's
  // container when it is not the portal node's own (NavigationMenu's
  // viewport).
  function render(node, target) {
    if (!node._templPortalOwner) node._templPortalOwner = node.parentElement;
    if (target) {
      target.appendChild(node);
      return;
    }
    if (!node.id) node.id = "templ-portal-" + ++uid;
    const container = containerFor(node);
    const owner = node._templPortalOwner;
    if (container !== document.body && owner.parentElement === container) container.insertBefore(node, node._templPortalGuards?.beforeOutside || owner);
    else container.appendChild(node);
  }

  function remove(node) {
    if (!node) return;
    setFocusManagerState(node, null);
    if (node.isConnected) node.remove();
  }

  // Tabbables inside the node count only once focus entered it, through an
  // outside guard or a pointer.
  function onFocus(event) {
    const node = event.currentTarget;
    if (!event.relatedTarget || !t().isOutsideEvent(event)) return;
    if (event.type === "focusin") {
      if (node._templFocusInsideDisabled) {
        t().enableFocusInside(node);
        node._templFocusInsideDisabled = false;
      }
    } else {
      t().disableFocusInside(node);
      node._templFocusInsideDisabled = true;
    }
  }

  function createOutsideGuards(node) {
    const { createFocusGuard } = window.templ.focusManager;
    const state = () => node._templFocusState;
    const beforeOutside = createFocusGuard("outside", (event) => {
      if (t().isOutsideEvent(event, node)) {
        state()?.beforeInside?.focus();
      } else {
        const domReference = state()?.domReference;
        if (domReference) t().getPreviousTabbable(domReference)?.focus();
      }
    });
    const afterOutside = createFocusGuard("outside", (event) => {
      if (t().isOutsideEvent(event, node)) {
        state()?.afterInside?.focus();
      } else {
        const domReference = state()?.domReference;
        if (domReference) t().getNextTabbable(domReference)?.focus();
        if (state()?.closeOnFocusOut) state()?.onOpenChange?.(false, "focus-out", event);
      }
    });
    const owns = document.createElement("span");
    owns.setAttribute("aria-owns", node.id);
    owns.style.cssText = "clip-path:inset(50%);position:fixed;top:0;left:0";
    node._templPortalOwner?.before(beforeOutside, owns, afterOutside);
    return { beforeOutside, afterOutside, owns };
  }

  function setFocusManagerState(node, state) {
    if (!node) return;
    node._templFocusState = state;
    const nonModal = !!state && !state.modal;

    if (nonModal && !node._templFocusListening) {
      node.addEventListener("focusin", onFocus, true);
      node.addEventListener("focusout", onFocus, true);
      node._templFocusListening = true;
    } else if (!nonModal && node._templFocusListening) {
      node.removeEventListener("focusin", onFocus, true);
      node.removeEventListener("focusout", onFocus, true);
      node._templFocusListening = false;
    }
    // Tabbable again before the focus manager's queued initial focus runs.
    if (state?.open && node._templFocusInsideDisabled) {
      t().enableFocusInside(node);
      node._templFocusInsideDisabled = false;
    }

    const shouldRenderGuards = nonModal && state.open;
    if (shouldRenderGuards && !node._templPortalGuards) {
      node._templPortalGuards = createOutsideGuards(node);
    } else if (!shouldRenderGuards && node._templPortalGuards) {
      const { beforeOutside, afterOutside, owns } = node._templPortalGuards;
      beforeOutside.remove();
      owns.remove();
      afterOutside.remove();
      node._templPortalGuards = null;
    }
  }

  window.templ = window.templ || {};
  window.templ.portal = { render, remove, setFocusManagerState, treeParent };
})();

// components/baseui/scroll_lock.js
// Port of @base-ui/utils/useScrollLock.ts. Helpers from useTimeout.ts,
// useAnimationFrame.ts, platform/os.ts, platform/engine.ts, @floating-ui/utils/dom,
// and @base-ui/react/utils/useAnchoredPopupScrollLock.ts live here as well.
(function () {
  "use strict";

  // @base-ui/utils/platform/{os,engine}.ts
  const lowerPlatform = navigator.platform.toLowerCase();
  const ios = /^i(os$|p)/.test(lowerPlatform) ||
    (lowerPlatform === "macintel" && navigator.maxTouchPoints > 1);
  const webkit = typeof CSS !== "undefined" && !!CSS.supports?.("-webkit-backdrop-filter:none");

  const ownerDocument = (referenceElement) => referenceElement?.ownerDocument || document;
  const ownerWindow = (referenceElement) =>
    (referenceElement?.nodeType === 9 ? referenceElement : ownerDocument(referenceElement)).defaultView || window;

  // @floating-ui/utils/dom: isOverflowElement
  function isOverflowElement(element) {
    const { overflow, overflowX, overflowY, display } = ownerWindow(element).getComputedStyle(element);
    return /auto|scroll|overlay|hidden|clip/.test(overflow + overflowY + overflowX) &&
      display !== "inline" && display !== "contents";
  }

  // @base-ui/utils/useTimeout.ts (the imperative helper; no React lifecycle).
  class Timeout {
    static create() { return new Timeout(); }
    currentId = 0;
    start(delay, fn) {
      this.clear();
      this.currentId = setTimeout(() => {
        this.currentId = 0;
        fn();
      }, delay);
    }
    isStarted() { return this.currentId !== 0; }
    clear = () => {
      if (this.currentId !== 0) {
        clearTimeout(this.currentId);
        this.currentId = 0;
      }
    };
  }

  // @base-ui/utils/useAnimationFrame.ts, including its production scheduler.
  class Scheduler {
    callbacks = [];
    callbacksCount = 0;
    nextId = 1;
    startId = 1;
    isScheduled = false;
    tick = (timestamp) => {
      this.isScheduled = false;
      const currentCallbacks = this.callbacks;
      const currentCallbacksCount = this.callbacksCount;
      this.callbacks = [];
      this.callbacksCount = 0;
      this.startId = this.nextId;
      if (currentCallbacksCount > 0) {
        for (let i = 0; i < currentCallbacks.length; i += 1) {
          currentCallbacks[i]?.(timestamp);
        }
      }
    };
    request(fn) {
      const id = this.nextId;
      this.nextId += 1;
      this.callbacks.push(fn);
      this.callbacksCount += 1;
      if (!this.isScheduled) {
        requestAnimationFrame(this.tick);
        this.isScheduled = true;
      }
      return id;
    }
    cancel(id) {
      const index = id - this.startId;
      if (index < 0 || index >= this.callbacks.length || this.callbacks[index] === null) return;
      this.callbacks[index] = null;
      this.callbacksCount -= 1;
    }
  }
  const scheduler = new Scheduler();
  class AnimationFrame {
    static create() { return new AnimationFrame(); }
    static request(fn) { return scheduler.request(fn); }
    static cancel(id) { scheduler.cancel(id); }
    currentId = null;
    request(fn) {
      this.cancel();
      this.currentId = scheduler.request(() => {
        this.currentId = null;
        fn();
      });
    }
    cancel = () => {
      if (this.currentId !== null) {
        scheduler.cancel(this.currentId);
        this.currentId = null;
      }
    };
  }

  let originalHtmlStyles = {};
  let originalBodyStyles = {};
  let originalHtmlScrollBehavior = '';

  // The viewport's overflow comes from <html> when it establishes its own scroll container, and
  // propagates from <body> otherwise. An `overflow` style on the other element doesn't lock the page.
  function getViewportScroller(html, body) {
    return isOverflowElement(html) ? html : body;
  }

  function isPageScrollLocked(win, html, body) {
    return /hidden|clip/.test(win.getComputedStyle(getViewportScroller(html, body)).overflowY);
  }

  function hasInsetScrollbars(referenceElement) {
    if (typeof document === 'undefined') {
      return false;
    }
    const doc = ownerDocument(referenceElement);
    const win = ownerWindow(doc);
    return win.innerWidth - doc.documentElement.clientWidth > 0;
  }

  function supportsStableScrollbarGutter(referenceElement) {
    const supported =
      typeof CSS !== 'undefined' && CSS.supports && CSS.supports('scrollbar-gutter', 'stable');

    if (!supported || typeof document === 'undefined') {
      return false;
    }

    const doc = ownerDocument(referenceElement);
    const html = doc.documentElement;
    const body = doc.body;

    const scrollContainer = getViewportScroller(html, body);

    const originalScrollContainerOverflowY = scrollContainer.style.overflowY;
    const originalHtmlStyleGutter = html.style.scrollbarGutter;

    html.style.scrollbarGutter = 'stable';

    scrollContainer.style.overflowY = 'scroll';
    const before = scrollContainer.offsetWidth;

    scrollContainer.style.overflowY = 'hidden';
    const after = scrollContainer.offsetWidth;

    scrollContainer.style.overflowY = originalScrollContainerOverflowY;
    html.style.scrollbarGutter = originalHtmlStyleGutter;

    return before === after;
  }

  function preventScrollOverlayScrollbars(referenceElement) {
    const doc = ownerDocument(referenceElement);
    const html = doc.documentElement;
    const body = doc.body;

    // If an `overflow` style is present on <html>, we need to lock it, because a lock on <body>
    // won't have any effect.
    // But if <body> has an `overflow` style (like `overflow-x: hidden`), we need to lock it
    // instead, as sticky elements shift otherwise.
    const elementToLock = getViewportScroller(html, body);
    const originalElementToLockStyles = {
      overflowY: elementToLock.style.overflowY,
      overflowX: elementToLock.style.overflowX,
    };

    Object.assign(elementToLock.style, {
      overflowY: 'hidden',
      overflowX: 'hidden',
    });

    return () => {
      Object.assign(elementToLock.style, originalElementToLockStyles);
    };
  }

  function preventScrollInsetScrollbars(referenceElement) {
    const doc = ownerDocument(referenceElement);
    const html = doc.documentElement;
    const body = doc.body;
    const win = ownerWindow(html);

    let scrollTop = 0;
    let scrollLeft = 0;
    let updateGutterOnly = false;
    const resizeFrame = AnimationFrame.create();

    // Pinch-zoom in Safari causes a shift. Just don't lock scroll if there's any pinch-zoom.
    if (webkit && (win.visualViewport?.scale ?? 1) !== 1) {
      return () => {};
    }

    function lockScroll() {
      /* DOM reads: */

      const htmlStyles = win.getComputedStyle(html);
      const bodyStyles = win.getComputedStyle(body);
      const htmlScrollbarGutterValue = htmlStyles.scrollbarGutter || '';
      const hasBothEdges = htmlScrollbarGutterValue.includes('both-edges');
      const scrollbarGutterValue = hasBothEdges ? 'stable both-edges' : 'stable';

      scrollTop = html.scrollTop;
      scrollLeft = html.scrollLeft;

      originalHtmlStyles = {
        scrollbarGutter: html.style.scrollbarGutter,
        overflowY: html.style.overflowY,
        overflowX: html.style.overflowX,
      };
      originalHtmlScrollBehavior = html.style.scrollBehavior;

      originalBodyStyles = {
        position: body.style.position,
        height: body.style.height,
        width: body.style.width,
        boxSizing: body.style.boxSizing,
        overflowY: body.style.overflowY,
        overflowX: body.style.overflowX,
        scrollBehavior: body.style.scrollBehavior,
      };

      const isScrollableY = html.scrollHeight > html.clientHeight;
      const isScrollableX = html.scrollWidth > html.clientWidth;
      const hasConstantOverflowY =
        htmlStyles.overflowY === 'scroll' || bodyStyles.overflowY === 'scroll';
      const hasConstantOverflowX =
        htmlStyles.overflowX === 'scroll' || bodyStyles.overflowX === 'scroll';

      // Values can be negative in Firefox
      const scrollbarWidth = Math.max(0, win.innerWidth - body.clientWidth);
      const scrollbarHeight = Math.max(0, win.innerHeight - body.clientHeight);

      // Avoid shift due to the default <body> margin. This does cause elements to be clipped
      // with whitespace. Warn if <body> has margins?
      const marginY = parseFloat(bodyStyles.marginTop) + parseFloat(bodyStyles.marginBottom);
      const marginX = parseFloat(bodyStyles.marginLeft) + parseFloat(bodyStyles.marginRight);
      const elementToLock = getViewportScroller(html, body);

      updateGutterOnly = supportsStableScrollbarGutter(referenceElement);

      /*
       * DOM writes:
       * Do not read the DOM past this point!
       */

      if (updateGutterOnly) {
        html.style.scrollbarGutter = scrollbarGutterValue;
        elementToLock.style.overflowY = 'hidden';
        elementToLock.style.overflowX = 'hidden';
        return;
      }

      Object.assign(html.style, {
        scrollbarGutter: scrollbarGutterValue,
        overflowY: 'hidden',
        overflowX: 'hidden',
      });

      if (isScrollableY || hasConstantOverflowY) {
        html.style.overflowY = 'scroll';
      }
      if (isScrollableX || hasConstantOverflowX) {
        html.style.overflowX = 'scroll';
      }

      Object.assign(body.style, {
        position: 'relative',
        height:
          marginY || scrollbarHeight ? `calc(100dvh - ${marginY + scrollbarHeight}px)` : '100dvh',
        width: marginX || scrollbarWidth ? `calc(100vw - ${marginX + scrollbarWidth}px)` : '100vw',
        boxSizing: 'border-box',
        // Assign the longhands that `cleanup` restores, so nothing is left behind.
        overflowY: 'hidden',
        overflowX: 'hidden',
        scrollBehavior: 'unset',
      });

      body.scrollTop = scrollTop;
      body.scrollLeft = scrollLeft;
      html.setAttribute('data-base-ui-scroll-locked', '');
      html.style.scrollBehavior = 'unset';
    }

    function cleanup() {
      Object.assign(html.style, originalHtmlStyles);
      Object.assign(body.style, originalBodyStyles);

      if (!updateGutterOnly) {
        html.scrollTop = scrollTop;
        html.scrollLeft = scrollLeft;
        html.removeAttribute('data-base-ui-scroll-locked');
        html.style.scrollBehavior = originalHtmlScrollBehavior;
      }
    }

    function handleResize() {
      cleanup();
      resizeFrame.request(lockScroll);
    }

    lockScroll();
    win.addEventListener('resize', handleResize);

    return () => {
      resizeFrame.cancel();
      cleanup();
      // Sometimes this cleanup can run after test teardown because it is called
      // in a `setTimeout(fn, 0)`. Guard the returned cleanup to avoid calling
      // `removeEventListener` when it is no longer available in tests.
      if (typeof win.removeEventListener === 'function') {
        win.removeEventListener('resize', handleResize);
      }
    };
  }

  class ScrollLocker {
    lockCount = 0;
    restore = null;
    timeoutLock = Timeout.create();
    timeoutUnlock = Timeout.create();

    acquire(referenceElement) {
      this.lockCount += 1;
      if (this.lockCount === 1 && this.restore === null) {
        this.timeoutLock.start(0, () => this.lock(referenceElement));
      }
      return this.release;
    }

    release = () => {
      this.lockCount -= 1;
      if (this.lockCount === 0 && this.restore) {
        this.timeoutUnlock.start(0, this.unlock);
      }
    };

    unlock = () => {
      if (this.lockCount === 0 && this.restore) {
        this.restore?.();
        this.restore = null;
      }
    };

    lock(referenceElement) {
      if (this.lockCount === 0 || this.restore !== null) {
        return;
      }

      const doc = ownerDocument(referenceElement);
      const html = doc.documentElement;
      const body = doc.body;
      const win = ownerWindow(html);

      // The page is already locked, either by the site author or by a non-Base UI overlay that
      // hasn't cleaned up yet. Leave it alone and wait for the lock to clear before taking over,
      // otherwise we'd snapshot the locked state and restore it after our own lock is released.
      if (isPageScrollLocked(win, html, body)) {
        const observer = new win.MutationObserver(() => {
          if (isPageScrollLocked(win, html, body)) {
            return;
          }
          observer.disconnect();
          this.restore = null;
          this.lock(referenceElement);
        });

        // Watch every attribute: locks are applied through inline styles, classes, or attributes
        // paired with a stylesheet (`data-scroll-locked` in react-remove-scroll, for example).
        const options = { attributes: true };

        observer.observe(html, options);
        observer.observe(body, options);

        this.restore = () => observer.disconnect();
        return;
      }

      const hasOverlayScrollbars = ios || !hasInsetScrollbars(referenceElement);

      // On iOS, scroll locking does not work if the navbar is collapsed. Due to numerous
      // side effects and bugs that arise on iOS, it must be researched extensively before
      // being enabled to ensure it doesn't cause the following issues:
      // - Textboxes must scroll into view when focused, nor cause a glitchy scroll animation.
      // - The navbar must not force itself into view and cause layout shift.
      // - Scroll containers must not flicker upon closing a popup when it has an exit animation.
      this.restore = hasOverlayScrollbars
        ? preventScrollOverlayScrollbars(referenceElement)
        : preventScrollInsetScrollbars(referenceElement);
    }
  }

  const SCROLL_LOCKER = new ScrollLocker();

  // @base-ui/react/utils/useAnchoredPopupScrollLock.ts: run after positioning.
  const VIEWPORT_WIDTH_TOLERANCE_PX = 20;
  function anchoredPopupScrollLock(enabled, touchOpen, positionerElement, referenceElement) {
    let touchOpenShouldLockScroll = false;
    if (enabled && touchOpen && positionerElement != null) {
      const viewportWidth = ownerDocument(positionerElement).documentElement.clientWidth;
      const popupWidth = positionerElement.offsetWidth;
      touchOpenShouldLockScroll = viewportWidth > 0 && popupWidth > 0 &&
        popupWidth >= viewportWidth - VIEWPORT_WIDTH_TOLERANCE_PX;
    }
    return enabled && (!touchOpen || touchOpenShouldLockScroll)
      ? SCROLL_LOCKER.acquire(referenceElement)
      : () => {};
  }

  window.templ = window.templ || {};
  window.templ.scrollLock = {
    acquire: (referenceElement) => SCROLL_LOCKER.acquire(referenceElement),
    anchoredPopup: anchoredPopupScrollLock,
  };
})();

// components/baseui/tabbable.js
// Port of @base-ui/react floating-ui-react/utils/tabbable.ts (1.6.0), Base UI's
// own tabbable implementation, with activeElement and contains from
// utils/element.ts and isElementVisible from utils/composite.ts.
(function () {
  "use strict";

  const CANDIDATE_SELECTOR = 'a[href],button,input,select,textarea,summary,details,iframe,object,embed,[tabindex],[contenteditable]:not([contenteditable="false"]),audio[controls],video[controls]';

  const nodeName = (element) => (element?.nodeName || "").toLowerCase();
  const isShadowRoot = (node) => typeof ShadowRoot !== "undefined" && node instanceof ShadowRoot;
  const isHTMLElement = (node) => node instanceof HTMLElement;

  // The focused element, through open shadow roots.
  function activeElement(doc) {
    let element = doc.activeElement;
    while (element?.shadowRoot?.activeElement != null) element = element.shadowRoot.activeElement;
    return element;
  }

  function contains(parent, child) {
    if (!parent || !child) return false;
    const rootNode = child.getRootNode?.();
    if (parent.contains(child)) return true;
    if (rootNode && isShadowRoot(rootNode)) {
      let next = child;
      while (next) {
        if (parent === next) return true;
        next = next.parentNode || next.host;
      }
    }
    return false;
  }

  function isHiddenByStyles(styles) {
    return styles.visibility === "hidden" || styles.visibility === "collapse";
  }

  function isElementVisible(element, styles = element ? getComputedStyle(element) : null) {
    if (!element || !element.isConnected || !styles || isHiddenByStyles(styles)) return false;
    if (typeof element.checkVisibility === "function") return element.checkVisibility();
    return styles.display !== "none" && styles.display !== "contents";
  }

  function getParentElement(element) {
    if (element.assignedSlot) return element.assignedSlot;
    if (element.parentElement) return element.parentElement;
    const rootNode = element.getRootNode();
    return isShadowRoot(rootNode) ? rootNode.host : null;
  }

  function getDetailsSummary(details) {
    for (const child of Array.from(details.children)) {
      if (nodeName(child) === "summary") return child;
    }
    return null;
  }

  function isWithinOpenDetailsSummary(element, details) {
    const summary = getDetailsSummary(details);
    return !!summary && (element === summary || contains(summary, element));
  }

  function isFocusableCandidate(element) {
    const name = element ? nodeName(element) : "";
    return element != null && element.matches(CANDIDATE_SELECTOR) &&
      (name !== "summary" || (element.parentElement != null && nodeName(element.parentElement) === "details" && getDetailsSummary(element.parentElement) === element)) &&
      (name !== "details" || getDetailsSummary(element) == null) &&
      (name !== "input" || element.type !== "hidden");
  }

  function isVisibleInTabbableTree(element, isAncestor) {
    const styles = getComputedStyle(element);
    if (!isAncestor) return isElementVisible(element, styles);
    return styles.display !== "none";
  }

  function isFocusableElement(element) {
    if (!isFocusableCandidate(element) || !element.isConnected || element.matches(":disabled")) return false;
    for (let current = element; current; current = getParentElement(current)) {
      const isAncestor = current !== element;
      const isSlot = nodeName(current) === "slot";
      if (current.hasAttribute("inert")) return false;
      if ((isAncestor && nodeName(current) === "details" && !current.open && !isWithinOpenDetailsSummary(element, current)) ||
        current.hasAttribute("hidden") || (!isSlot && !isVisibleInTabbableTree(current, isAncestor))) {
        return false;
      }
    }
    return true;
  }

  function getTabIndex(element) {
    const tabIndex = element.tabIndex;
    if (tabIndex < 0) {
      const name = nodeName(element);
      if (name === "details" || name === "audio" || name === "video" || (isHTMLElement(element) && element.isContentEditable)) return 0;
    }
    return tabIndex;
  }

  function getNamedRadioInput(element) {
    if (nodeName(element) !== "input") return null;
    return element.type === "radio" && element.name !== "" ? element : null;
  }

  function isTabbableRadio(element, candidates) {
    const input = getNamedRadioInput(element);
    if (!input) return true;
    const checkedRadio = candidates.find((candidate) => {
      const radio = getNamedRadioInput(candidate);
      return radio?.name === input.name && radio.form === input.form && radio.checked;
    });
    if (checkedRadio) return checkedRadio === input;
    return candidates.find((candidate) => {
      const radio = getNamedRadioInput(candidate);
      return radio?.name === input.name && radio.form === input.form;
    }) === input;
  }

  function getComposedChildren(container) {
    if (isHTMLElement(container) && nodeName(container) === "slot") {
      const assignedElements = container.assignedElements({ flatten: true });
      if (assignedElements.length > 0) return assignedElements;
    }
    if (isHTMLElement(container) && container.shadowRoot) return Array.from(container.shadowRoot.children);
    return Array.from(container.children);
  }

  function appendCandidates(container, list) {
    getComposedChildren(container).forEach((child) => {
      if (isFocusableCandidate(child)) list.push(child);
      appendCandidates(child, list);
    });
  }

  function appendMatchingElements(container, selector, list) {
    getComposedChildren(container).forEach((child) => {
      if (isHTMLElement(child) && child.matches(selector)) list.push(child);
      appendMatchingElements(child, selector, list);
    });
  }

  function isTabbable(element) {
    return isFocusableElement(element) && getTabIndex(element) >= 0;
  }

  function focusable(container) {
    const candidates = [];
    appendCandidates(container, candidates);
    return candidates.filter(isFocusableElement);
  }

  function tabbable(container) {
    const candidates = focusable(container);
    return candidates.filter((element) => getTabIndex(element) >= 0 && isTabbableRadio(element, candidates));
  }

  function getTabbableIn(container, dir) {
    const list = tabbable(container);
    const len = list.length;
    if (len === 0) return undefined;
    const active = activeElement(container.ownerDocument);
    const index = list.indexOf(active);
    const nextIndex = index === -1 ? (dir === 1 ? 0 : len - 1) : index + dir;
    return list[nextIndex];
  }

  function getNextTabbable(referenceElement) {
    return getTabbableIn(referenceElement.ownerDocument.body, 1) || referenceElement;
  }

  function getPreviousTabbable(referenceElement) {
    return getTabbableIn(referenceElement.ownerDocument.body, -1) || referenceElement;
  }

  function getTabbableNearElement(referenceElement, dir) {
    if (!referenceElement) return null;
    const list = tabbable(referenceElement.ownerDocument.body);
    const elementCount = list.length;
    if (elementCount === 0) return null;
    const index = list.indexOf(referenceElement);
    if (index === -1) return null;
    return list[(index + dir + elementCount) % elementCount];
  }

  function getTabbableAfterElement(referenceElement) {
    return getTabbableNearElement(referenceElement, 1);
  }

  function getTabbableBeforeElement(referenceElement) {
    return getTabbableNearElement(referenceElement, -1);
  }

  function isOutsideEvent(event, container) {
    const containerElement = container || event.currentTarget;
    const relatedTarget = event.relatedTarget;
    return !relatedTarget || !contains(containerElement, relatedTarget);
  }

  // data-tabindex is Base UI's own marker for the tabindex it took away.
  function disableFocusInside(container) {
    tabbable(container).forEach((element) => {
      element.dataset.tabindex = element.getAttribute("tabindex") || "";
      element.setAttribute("tabindex", "-1");
    });
  }

  function enableFocusInside(container) {
    const elements = [];
    appendMatchingElements(container, "[data-tabindex]", elements);
    elements.forEach((element) => {
      const tabindex = element.dataset.tabindex;
      delete element.dataset.tabindex;
      if (tabindex) element.setAttribute("tabindex", tabindex);
      else element.removeAttribute("tabindex");
    });
  }

  window.templ = window.templ || {};
  window.templ.tabbable = {
    activeElement,
    contains,
    isElementVisible,
    isTabbable,
    focusable,
    tabbable,
    getNextTabbable,
    getPreviousTabbable,
    getTabbableAfterElement,
    getTabbableBeforeElement,
    isOutsideEvent,
    disableFocusInside,
    enableFocusInside,
  };
})();

// components/baseui/use_anchor_positioning.js
// Port of @base-ui/react utils/useAnchorPositioning.ts (1.6.0) over
// window.FloatingUIDOM from components/floatingui, with the floatingStyles of
// @floating-ui/react's useFloating.
//
// useAnchorPositioning(options) runs while the popup is mounted: it positions
// the positioner against the anchor and keeps it there (autoUpdate), and
// returns { cleanup, positioned }, where positioned resolves after the first
// position.
//
//   anchor              element, or a virtual element with getBoundingClientRect
//   positioner          the element that is positioned
//   parts               elements that render data-side and data-align (positioner, popup, arrow)
//   arrow               the arrow element, if any
//   positionMethod      "absolute" or "fixed"
//   side                top, right, bottom, left, inline-start, inline-end
//   align               start, center, end
//   sideOffset, alignOffset, collisionPadding, arrowPadding, sticky
//   collisionAvoidance  { side, align, fallbackAxisSide }
//   shiftCrossAxis, lazyFlip, disableAnchorTracking
//   inline              an extra middleware placed first, like the source
//   applyPosition       a function; while it returns false the positioner keeps
//                       its own position (select aligned with its trigger), the
//                       variables are still set
//   onPosition(result)  called after every position
//
//   adaptiveOrigin      true for popups with a viewport part (NavigationMenu):
//                       left/top (right/bottom on the top and left sides) in
//                       place of the transform, so the size and position can
//                       transition together while it stays anchored
//
// The returned setAnchor(element) moves it to another anchor without
// unpositioning it, like refs.setPositionReference.
(function () {
  "use strict";

  const getSide = (placement) => placement.split("-")[0];
  const getAlignment = (placement) => placement.split("-")[1];
  const getSideAxis = (side) => (side === "top" || side === "bottom" ? "y" : "x");

  function getLogicalSide(sideParam, renderedSide, isRtl) {
    const isLogicalSideParam = sideParam === "inline-start" || sideParam === "inline-end";
    const logicalRight = isRtl ? "inline-start" : "inline-end";
    const logicalLeft = isRtl ? "inline-end" : "inline-start";
    return {
      top: "top",
      right: isLogicalSideParam ? logicalRight : "right",
      bottom: "bottom",
      left: isLogicalSideParam ? logicalLeft : "left",
    }[renderedSide];
  }

  // DirectionProvider pendant: the nearest dir attribute.
  function isRtlAt(element) {
    const el = element?.closest ? element : element?.contextElement;
    return window.templ.direction.useDirection(el) === "rtl";
  }

  // utils/hideMiddleware.ts: an anchor with an empty rect counts as hidden too.
  function hideMiddleware() {
    const nativeHideFn = window.FloatingUIDOM.hide().fn;
    return {
      name: "hide",
      async fn(state) {
        const { width, height, x, y } = state.rects.reference;
        const anchorHidden = width === 0 && height === 0 && x === 0 && y === 0;
        const nativeHideResult = await nativeHideFn(state);
        return { data: { referenceHidden: nativeHideResult.data?.referenceHidden || anchorHidden } };
      },
    };
  }

  // floating-ui-react/middleware/arrow.ts: Base UI's fork of arrow() that
  // measures against the positioner, not the arrow's offset parent.
  function arrowMiddleware({ element, padding = 0 }) {
    return {
      name: "arrow",
      async fn(state) {
        const { x, y, placement, rects, platform, elements, middlewareData } = state;
        const paddingObject = typeof padding === "number"
          ? { top: padding, right: padding, bottom: padding, left: padding }
          : { top: 0, right: 0, bottom: 0, left: 0, ...padding };
        const coords = { x, y };
        const axis = getSideAxis(getSide(placement)) === "y" ? "x" : "y";
        const length = axis === "y" ? "height" : "width";
        const arrowDimensions = await platform.getDimensions(element);
        const isYAxis = axis === "y";
        const minProp = isYAxis ? "top" : "left";
        const maxProp = isYAxis ? "bottom" : "right";
        const clientProp = isYAxis ? "clientHeight" : "clientWidth";
        const endDiff = rects.reference[length] + rects.reference[axis] - coords[axis] - rects.floating[length];
        const startDiff = coords[axis] - rects.reference[axis];
        const clientSize = elements.floating[clientProp] || rects.floating[length];
        const centerToReference = endDiff / 2 - startDiff / 2;
        // Padding large enough to push the arrow off center is reduced.
        const largestPossiblePadding = clientSize / 2 - arrowDimensions[length] / 2 - 1;
        const minPadding = Math.min(paddingObject[minProp], largestPossiblePadding);
        const maxPadding = Math.min(paddingObject[maxProp], largestPossiblePadding);
        const min = minPadding;
        const max = clientSize - arrowDimensions[length] - maxPadding;
        const center = clientSize / 2 - arrowDimensions[length] / 2 + centerToReference;
        const offset = Math.min(Math.max(min, center), max);
        // A reference too small for an aligned arrow moves the popup itself,
        // with one reset so shift() still runs.
        const shouldAddOffset = !middlewareData.arrow && getAlignment(placement) != null && center !== offset &&
          rects.reference[length] / 2 - (center < min ? minPadding : maxPadding) - arrowDimensions[length] / 2 < 0;
        const alignmentOffset = shouldAddOffset ? (center < min ? center - min : center - max) : 0;
        return {
          [axis]: coords[axis] + alignmentOffset,
          data: {
            [axis]: offset,
            centerOffset: center - offset - alignmentOffset,
            ...(shouldAddOffset && { alignmentOffset }),
          },
          reset: shouldAddOffset,
        };
      },
    };
  }

  // @floating-ui/react roundByDPR
  function roundByDPR(element, value) {
    const dpr = element.ownerDocument.defaultView.devicePixelRatio || 1;
    return Math.round(value * dpr) / dpr;
  }

  // utils/adaptiveOriginMiddleware.ts
  const DEFAULT_SIDES = { sideX: "left", sideY: "top" };
  const adaptiveOriginMiddleware = {
    name: "adaptiveOrigin",
    async fn(state) {
      const { x: rawX, y: rawY, rects: { floating: floatRect }, elements: { floating }, platform, strategy, placement } = state;
      const win = floating.ownerDocument.defaultView;
      const styles = win.getComputedStyle(floating);
      const hasTransition = styles.transitionDuration !== "0s" && styles.transitionDuration !== "";
      if (!hasTransition) return { x: rawX, y: rawY, data: DEFAULT_SIDES };
      const offsetParent = await platform.getOffsetParent?.(floating);
      let offsetDimensions = { width: 0, height: 0 };
      if (strategy === "fixed" && win?.visualViewport) {
        offsetDimensions = { width: win.visualViewport.width, height: win.visualViewport.height };
      } else if (offsetParent === win) {
        const doc = floating.ownerDocument;
        offsetDimensions = { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight };
      } else if (await platform.isElement?.(offsetParent)) {
        offsetDimensions = await platform.getDimensions(offsetParent);
      }
      const currentSide = getSide(placement);
      let x = rawX;
      let y = rawY;
      if (currentSide === "left") x = offsetDimensions.width - (rawX + floatRect.width);
      if (currentSide === "top") y = offsetDimensions.height - (rawY + floatRect.height);
      return {
        x,
        y,
        data: { sideX: currentSide === "left" ? "right" : DEFAULT_SIDES.sideX, sideY: currentSide === "top" ? "bottom" : DEFAULT_SIDES.sideY },
      };
    },
  };

  function useAnchorPositioning(options) {
    let {
      anchor,
    } = options;
    const {
      positioner,
      arrow: arrowEl = null,
      positionMethod = "absolute",
      side: sideParam = "bottom",
      sideOffset = 0,
      align = "center",
      alignOffset = 0,
      collisionPadding: collisionPaddingParam = 5,
      sticky = false,
      arrowPadding = 5,
      disableAnchorTracking = false,
      inline: inlineMiddleware,
      collisionAvoidance = {},
      shiftCrossAxis = false,
      lazyFlip = false,
      applyPosition = () => true,
      adaptiveOrigin = false,
      onPosition,
    } = options;
    const parts = (options.parts || [positioner]).filter(Boolean);
    const { computePosition, autoUpdate, offset, flip, shift, limitShift, size } = window.FloatingUIDOM;

    const collisionAvoidanceSide = collisionAvoidance.side || "flip";
    const collisionAvoidanceAlign = collisionAvoidance.align || "flip";
    const collisionAvoidanceFallbackAxisSide = collisionAvoidance.fallbackAxisSide || "end";
    // Base UI reads useDirection in the positioner.
    const isRtl = isRtlAt(positioner);
    let mountSide = null;

    // Create a bias to the preferred side. On iOS, when the software keyboard
    // opens, the input is exactly centered and could flip to the top.
    const bias = 1;
    const biasTop = sideParam === "bottom" ? bias : 0;
    const biasBottom = sideParam === "top" ? bias : 0;
    const biasLeft = sideParam === "right" ? bias : 0;
    const biasRight = sideParam === "left" ? bias : 0;
    const padding = typeof collisionPaddingParam === "number"
      ? { top: collisionPaddingParam, right: collisionPaddingParam, bottom: collisionPaddingParam, left: collisionPaddingParam }
      : collisionPaddingParam;
    const collisionPadding = {
      top: (padding.top || 0) + biasTop,
      right: (padding.right || 0) + biasRight,
      bottom: (padding.bottom || 0) + biasBottom,
      left: (padding.left || 0) + biasLeft,
    };
    const commonCollisionProps = { boundary: "clippingAncestors", padding: collisionPadding };

    function getOffsetData(state) {
      return {
        side: getLogicalSide(sideParam, getSide(state.placement), isRtl),
        align: getAlignment(state.placement) || "center",
        anchor: { width: state.rects.reference.width, height: state.rects.reference.height },
        positioner: { width: state.rects.floating.width, height: state.rects.floating.height },
      };
    }
    const resolveOffset = (value, state) => (typeof value === "function" ? value(getOffsetData(state)) : value);

    const shiftDisabled = collisionAvoidanceAlign === "none" && collisionAvoidanceSide !== "shift";
    const crossAxisShiftEnabled = !shiftDisabled && (sticky || shiftCrossAxis || collisionAvoidanceSide === "shift");

    function middleware() {
      const list = [];
      if (inlineMiddleware) list.push(inlineMiddleware);
      list.push(offset((state) => {
        const sideAxis = resolveOffset(sideOffset, state);
        const alignAxis = resolveOffset(alignOffset, state);
        return { mainAxis: sideAxis, crossAxis: alignAxis, alignmentAxis: alignAxis };
      }));
      const flipMiddleware = collisionAvoidanceSide === "none" ? null : flip({
        ...commonCollisionProps,
        // The popup flips once it was limited by its --available-height and
        // resizes, since the size() padding is smaller than this one.
        padding: {
          top: collisionPadding.top + bias,
          right: collisionPadding.right + bias,
          bottom: collisionPadding.bottom + bias,
          left: collisionPadding.left + bias,
        },
        mainAxis: !shiftCrossAxis && collisionAvoidanceSide === "flip",
        crossAxis: collisionAvoidanceAlign === "flip" ? "alignment" : false,
        fallbackAxisSideDirection: collisionAvoidanceFallbackAxisSide,
      });
      const shiftMiddleware = shiftDisabled ? null : shift((data) => {
        const html = data.elements.floating.ownerDocument.documentElement;
        return {
          ...commonCollisionProps,
          // The layout viewport, so pinch zooming does not shift context menus.
          rootBoundary: shiftCrossAxis ? { x: 0, y: 0, width: html.clientWidth, height: html.clientHeight } : undefined,
          mainAxis: collisionAvoidanceAlign !== "none",
          crossAxis: crossAxisShiftEnabled,
          limiter: sticky || shiftCrossAxis ? undefined : limitShift((limitData) => {
            if (!arrowEl) return {};
            const { width, height } = arrowEl.getBoundingClientRect();
            const sideAxis = getSideAxis(getSide(limitData.placement));
            const arrowSize = sideAxis === "y" ? width : height;
            const offsetAmount = sideAxis === "y"
              ? collisionPadding.left + collisionPadding.right
              : collisionPadding.top + collisionPadding.bottom;
            return { offset: arrowSize / 2 + offsetAmount / 2 };
          }),
        };
      });
      // https://floating-ui.com/docs/flip#combining-with-shift
      if (collisionAvoidanceSide === "shift" || collisionAvoidanceAlign === "shift" || align === "center") {
        list.push(shiftMiddleware, flipMiddleware);
      } else {
        list.push(flipMiddleware, shiftMiddleware);
      }
      list.push(
        size({
          ...commonCollisionProps,
          apply({ elements: { floating }, availableWidth, availableHeight, rects }) {
            const style = floating.style;
            style.setProperty("--available-width", `${availableWidth}px`);
            style.setProperty("--available-height", `${availableHeight}px`);
            // Snap the anchor size to device pixels, so the popup's visual
            // width matches the anchor's.
            const dpr = floating.ownerDocument.defaultView.devicePixelRatio || 1;
            const { x, y, width, height } = rects.reference;
            const anchorWidth = (Math.round((x + width) * dpr) - Math.round(x * dpr)) / dpr;
            const anchorHeight = (Math.round((y + height) * dpr) - Math.round(y * dpr)) / dpr;
            style.setProperty("--anchor-width", `${anchorWidth}px`);
            style.setProperty("--anchor-height", `${anchorHeight}px`);
          },
        }),
        // transform-origin relies on an arrow element, a detached one when
        // the popup has none.
        arrowMiddleware({ element: arrowEl || document.createElement("div"), padding: arrowPadding }),
        {
          name: "transformOrigin",
          fn(state) {
            const { elements, middlewareData, placement: renderedPlacement, rects, y } = state;
            const currentRenderedSide = getSide(renderedPlacement);
            const currentRenderedAxis = getSideAxis(currentRenderedSide);
            const arrowX = middlewareData.arrow?.x || 0;
            const arrowY = middlewareData.arrow?.y || 0;
            const arrowWidth = arrowEl?.clientWidth || 0;
            const arrowHeight = arrowEl?.clientHeight || 0;
            const transformX = arrowX + arrowWidth / 2;
            const transformY = arrowY + arrowHeight / 2;
            const shiftY = Math.abs(middlewareData.shift?.y || 0);
            const halfAnchorHeight = rects.reference.height / 2;
            const sideOffsetValue = resolveOffset(sideOffset, state);
            const isOverlappingAnchor = shiftY > sideOffsetValue;
            const adjacentTransformOrigin = {
              top: `${transformX}px calc(100% + ${sideOffsetValue}px)`,
              bottom: `${transformX}px ${-sideOffsetValue}px`,
              left: `calc(100% + ${sideOffsetValue}px) ${transformY}px`,
              right: `${-sideOffsetValue}px ${transformY}px`,
            }[currentRenderedSide];
            const overlapTransformOrigin = `${transformX}px ${rects.reference.y + halfAnchorHeight - y}px`;
            elements.floating.style.setProperty(
              "--transform-origin",
              crossAxisShiftEnabled && currentRenderedAxis === "y" && isOverlappingAnchor
                ? overlapTransformOrigin
                : adjacentTransformOrigin,
            );
            return {};
          },
        },
        hideMiddleware(),
        adaptiveOrigin ? adaptiveOriginMiddleware : null,
      );
      return list.filter(Boolean);
    }

    function placement() {
      const side = mountSide || {
        top: "top",
        right: "right",
        bottom: "bottom",
        left: "left",
        "inline-end": isRtl ? "left" : "right",
        "inline-start": isRtl ? "right" : "left",
      }[sideParam];
      return align === "center" ? side : `${side}-${align}`;
    }

    // Not positioned yet: fixed, so autoFocus does not scroll, and invisible.
    positioner.style.position = "fixed";
    positioner.style.opacity = "0";

    let active = true;
    let resolvePositioned;
    const positioned = new Promise((resolve) => {
      resolvePositioned = resolve;
    });

    function update() {
      return computePosition(anchor, positioner, {
        placement: placement(),
        strategy: positionMethod,
        middleware: middleware(),
      }).then((result) => {
        if (!active) return;
        const style = positioner.style;
        const renderedSide = getSide(result.placement);
        const renderedAlign = getAlignment(result.placement) || "center";
        const logicalSide = getLogicalSide(sideParam, renderedSide, isRtl);
        style.opacity = "";
        if (applyPosition()) {
          style.position = positionMethod;
          if (adaptiveOrigin) {
            // { position, [sideX]: x, [sideY]: y }
            const { sideX, sideY } = result.middlewareData.adaptiveOrigin || DEFAULT_SIDES;
            ["left", "top", "right", "bottom"].forEach((prop) => {
              if (prop !== sideX && prop !== sideY) style[prop] = "";
            });
            style[sideX] = `${result.x}px`;
            style[sideY] = `${result.y}px`;
          } else {
            // floatingStyles of useFloating with transform: true
            style.left = "0px";
            style.top = "0px";
            style.transform = `translate(${roundByDPR(positioner, result.x)}px, ${roundByDPR(positioner, result.y)}px)`;
            if ((positioner.ownerDocument.defaultView.devicePixelRatio || 1) >= 1.5) style.willChange = "transform";
          }
          parts.forEach((part) => part.setAttribute("data-side", logicalSide));
        }
        parts.forEach((part) => part.setAttribute("data-align", renderedAlign));
        positioner.toggleAttribute("data-anchor-hidden", !!result.middlewareData.hide?.referenceHidden);
        if (arrowEl) {
          arrowEl.style.position = "absolute";
          arrowEl.style.left = result.middlewareData.arrow?.x != null ? `${result.middlewareData.arrow.x}px` : "";
          arrowEl.style.top = result.middlewareData.arrow?.y != null ? `${result.middlewareData.arrow.y}px` : "";
          arrowEl.toggleAttribute("data-uncentered", result.middlewareData.arrow?.centerOffset !== 0);
        }
        // lazyFlip locks the side once positioned, so a filtered list that
        // resizes does not flip back and forth.
        if (lazyFlip) mountSide = renderedSide;
        onPosition?.(result, logicalSide);
        resolvePositioned();
      });
    }

    const autoUpdateOptions = {
      elementResize: !disableAnchorTracking && typeof ResizeObserver !== "undefined",
      layoutShift: !disableAnchorTracking && typeof IntersectionObserver !== "undefined",
    };
    let stopAutoUpdate = autoUpdate(anchor, positioner, update, autoUpdateOptions);

    return {
      positioned,
      update,
      setAnchor(next) {
        if (!active || next === anchor) return;
        stopAutoUpdate();
        anchor = next;
        stopAutoUpdate = autoUpdate(anchor, positioner, update, autoUpdateOptions);
      },
      cleanup() {
        active = false;
        stopAutoUpdate();
        resolvePositioned();
      },
    };
  }

  window.templ = window.templ || {};
  window.templ.anchorPositioning = { useAnchorPositioning };
})();

// components/baseui/use_click.js
// Port of @base-ui/react floating-ui-react/hooks/useClick.ts (1.6.0).
// Opens or closes a popup when its trigger is pressed.
//
//   const cleanup = window.templ.click.useClick(trigger, options)
//
//   event           "click" (default), "mousedown", or "mousedown-only"
//   toggle          a repeated press closes (default true), or a function
//                   read on every press
//   ignoreMouse     mouse presses do nothing (default false)
//   stickIfOpen     a popup opened by hover or focus stays on a click (default
//                   true), or a function read on every press
//   touchOpenDelay  ms before a touch opens (default 0)
//   isOpen()        whether the popup is open
//   isActiveTrigger()  whether this trigger opened it, default true
//   openEventType() the type of the event that opened it, if any
//   onOpenChange(open, event, pointerType)  requests the change
//
// With "mousedown" the open waits one frame, until the browser moved focus,
// instead of preventing the default, which would show :focus-visible.
(function () {
  "use strict";

  const TYPEABLE_SELECTOR = "input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])";
  const isMouseLikePointerType = (pointerType) => pointerType === "mouse" || pointerType === "pen";

  function useClick(trigger, options) {
    const {
      event: eventOption = "click",
      toggle = true,
      ignoreMouse = false,
      stickIfOpen = true,
      touchOpenDelay = 0,
      isOpen,
      isActiveTrigger = () => true,
      openEventType = () => null,
      onOpenChange,
    } = options;
    const read = (value) => (typeof value === "function" ? value() : value);
    let pointerType;
    let frame = 0;
    let touchOpenTimer = 0;

    function setOpenWithTouchDelay(nextOpen, event, type) {
      if (nextOpen && type === "touch" && touchOpenDelay > 0) {
        clearTimeout(touchOpenTimer);
        touchOpenTimer = setTimeout(() => onOpenChange(true, event, type), touchOpenDelay);
      } else {
        onOpenChange(nextOpen, event, type);
      }
    }

    function getNextOpen(isClickLikeOpenEvent) {
      const open = isOpen();
      // Moving between triggers always opens the newly active one.
      if (open && !isActiveTrigger()) return true;
      // A closed popup opens on the next press.
      if (!open) return true;
      // Non toggle mode never closes on a repeated press.
      if (!read(toggle)) return true;
      // A popup opened by hover or focus stays until a click like event closes it.
      const openType = openEventType();
      if (openType && read(stickIfOpen)) return !isClickLikeOpenEvent(openType);
      return false;
    }

    function onPointerDown(event) {
      pointerType = event.pointerType;
    }

    function onMouseDown(event) {
      const type = pointerType;
      if (event.button !== 0 || eventOption === "click" || (isMouseLikePointerType(type) && ignoreMouse)) return;
      const nextOpen = getNextOpen((openType) => openType === "click" || openType === "mousedown");
      // Focus is always set on typeable elements, which open at once.
      if (event.target instanceof Element && event.target.matches(TYPEABLE_SELECTOR)) {
        setOpenWithTouchDelay(nextOpen, event, type);
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setOpenWithTouchDelay(nextOpen, event, type));
    }

    function onClick(event) {
      if (eventOption === "mousedown-only") return;
      const type = pointerType;
      if (eventOption === "mousedown" && type) {
        pointerType = undefined;
        return;
      }
      if (isMouseLikePointerType(type) && ignoreMouse) return;
      const nextOpen = getNextOpen((openType) => ["click", "mousedown", "keydown", "keyup"].includes(openType));
      setOpenWithTouchDelay(nextOpen, event, type);
    }

    function onKeyDown() {
      pointerType = undefined;
    }

    trigger.addEventListener("pointerdown", onPointerDown);
    trigger.addEventListener("mousedown", onMouseDown);
    trigger.addEventListener("click", onClick);
    trigger.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(touchOpenTimer);
      trigger.removeEventListener("pointerdown", onPointerDown);
      trigger.removeEventListener("mousedown", onMouseDown);
      trigger.removeEventListener("click", onClick);
      trigger.removeEventListener("keydown", onKeyDown);
    };
  }

  window.templ = window.templ || {};
  window.templ.click = { useClick };
})();

// components/baseui/use_collapsible_panel.js
// Port of @base-ui/react collapsible/panel/useCollapsiblePanel.ts (1.6.0), the
// panel of Collapsible and Accordion. How a panel opens and closes depends on
// its motion, read from its computed style:
// - none: open and close at once, no starting or ending style.
// - CSS transition or keyframe animation: measured to pixels, starting style
//   for one frame on open, ending style one frame after close, hidden once the
//   animations finished, then back to auto.
// The size is exposed as <prefix>-height and <prefix>-width, for example
// --collapsible-panel-height or --accordion-panel-height.
//
// Left out: hidden="until-found" with find in page, which no shadcn panel
// uses, and React.Activity.
(function () {
  "use strict";

  const transition = () => window.templ.transition;

  function getAnimationType(panel, hasSuppressedMountAnimation) {
    const style = getComputedStyle(panel);
    const nonZero = (value) => value.split(",").some((part) => Number.parseFloat(part) > 0);
    const hasAnimation = (style.animationName.split(",").some((name) => name.trim() !== "none" && name.trim() !== "") ||
      hasSuppressedMountAnimation) && nonZero(style.animationDuration);
    const hasTransition = nonZero(style.transitionDuration);
    if (hasTransition) return "css-transition";
    if (hasAnimation) return "css-animation";
    return "none";
  }

  function setDimensions(panel, prefix, dimensions) {
    const px = (value) => (value === undefined ? "auto" : value + "px");
    panel.style.setProperty(prefix + "-height", px(dimensions?.height));
    panel.style.setProperty(prefix + "-width", px(dimensions?.width));
  }

  function getDimensions(panel) {
    return { height: panel.scrollHeight, width: panel.scrollWidth };
  }

  // Resets alignment styles that distort scroll sizes while measuring.
  function measureWithoutLayoutStyles(panel) {
    const keys = ["justify-content", "align-items", "align-content", "justify-items"];
    const original = keys.map((key) => panel.style.getPropertyValue(key));
    keys.forEach((key) => panel.style.setProperty(key, "initial", "important"));
    const dimensions = getDimensions(panel);
    requestAnimationFrame(() => keys.forEach((key, i) => {
      if (original[i] === "") panel.style.removeProperty(key);
      else panel.style.setProperty(key, original[i]);
    }));
    return dimensions;
  }

  // A panel that renders open skips its keyframe mount animation until it has
  // been closed once, so the server rendered first paint does not shift.
  function mount(panel, prefix, isOpen) {
    setDimensions(panel, prefix, null);
    if (!isOpen) return;
    panel._templPreventMountAnimation = true;
    panel.style.setProperty("animation-name", "none");
  }

  // The type is read after the new state applied, since the motion classes
  // hang on data-open and data-closed, like the source's layout effect after
  // the render with the new state.
  // shared are the parts that render the root's transition status with the
  // panel, { parts, styleParts } as window.templ.transition takes them: the
  // collapsible's root and trigger, the accordion's item and header.
  function statusOf(panel, shared) {
    return { parts: [panel, ...(shared.parts || [])], styleParts: shared.styleParts || [] };
  }

  function open(panel, prefix, shared = {}) {
    const parts = statusOf(panel, shared);
    panel.hidden = false;
    transition().open(parts, panel, () => setDimensions(panel, prefix, null));
    const type = getAnimationType(panel, false);
    if (type === "none") {
      transition().reset(parts, true);
      setDimensions(panel, prefix, null);
      return;
    }
    setDimensions(panel, prefix, type === "css-transition" ? measureWithoutLayoutStyles(panel) : getDimensions(panel));
  }

  // onUnmount runs once the panel is hidden, Base UI's mounted turning false.
  function close(panel, prefix, onUnmount, shared = {}) {
    const parts = statusOf(panel, shared);
    const hasSuppressedMountAnimation = !!panel._templPreventMountAnimation;
    if (hasSuppressedMountAnimation) {
      panel._templPreventMountAnimation = false;
      panel.style.removeProperty("animation-name");
    }
    const unmount = () => {
      panel.hidden = true;
      setDimensions(panel, prefix, null);
      onUnmount?.();
    };
    transition().close(parts, panel, unmount, {
      deferEnding: true,
      onEnding() {
        const dimensions = getDimensions(panel);
        if (!dimensions.height && !dimensions.width) return false;
        setDimensions(panel, prefix, dimensions);
      },
    });
    const type = getAnimationType(panel, hasSuppressedMountAnimation);
    if (type === "none") {
      transition().reset(parts, false);
      unmount();
      return;
    }
    // Measured as soon as the close is requested, before the ending style
    // applies, so an interrupted open closes from its current size.
    setDimensions(panel, prefix, getDimensions(panel));
  }

  window.templ = window.templ || {};
  window.templ.collapsiblePanel = { mount, open, close };
})();

// components/baseui/use_dismiss.js
// Port of @base-ui/react floating-ui-react/hooks/useDismiss.ts (1.6.0).
// Closes an open popup on Escape and on a press outside of it.
//
// useDismiss(options) runs while the popup is open, like the source's effect:
// call it on open and call the cleanup it returns on close.
//
//   floating           the popup element (required)
//   reference          the trigger element, or a list of them (the input for a combobox)
//   onOpenChange(open, reason, event)  requests the close, returns true when accepted
//   escapeKey          true, or a function read on every key press
//   outsidePress       true, false, or a function(event) that returns whether to dismiss
//   outsidePressEvent  "sloppy" (press), "intentional" (click), { mouse, touch }, or a function
//   referencePress     false, true, or a function: a press on the reference closes
//   bubbles            true, or { escapeKey, outsidePress }
//
// What differs from the source comes from having no React tree:
// - Base UI marks events inside its React tree, portals included. Here that tree
//   is the DOM plus the portal owners from portal.js, see withinTree.
// - The floating tree is every open useDismiss: a child is one whose popup lies
//   inside this popup's tree.
// - Options React re-reads on every render may be functions, read per event.
(function () {
  "use strict";

  const webkit = typeof CSS !== "undefined" && !!CSS.supports?.("-webkit-backdrop-filter:none");

  // Open instances, the FloatingTree pendant.
  const instances = new Set();

  // IME composition: Escape that settles a composition closes the compose
  // menu, not the popup. Safari fires compositionend before keydown.
  let isComposing = false;
  let compositionTimer = 0;
  document.addEventListener("compositionstart", () => {
    clearTimeout(compositionTimer);
    isComposing = true;
  });
  document.addEventListener("compositionend", () => {
    compositionTimer = setTimeout(() => {
      isComposing = false;
    }, webkit ? 5 : 0);
  });

  function getTarget(event) {
    return event.composedPath?.()[0] || event.target;
  }

  function contains(parent, child) {
    return !!parent && !!child && (parent === child || parent.contains(child));
  }

  // The React tree pendant: up through the DOM, and from a portaled element
  // on to the place it was declared.
  function withinTree(root, target) {
    for (let node = target; node; node = window.templ.portal.treeParent(node)) {
      if (node === root) return true;
    }
    return false;
  }

  function isLastTraversableNode(node) {
    return ["html", "body", "#document"].includes(node.nodeName.toLowerCase());
  }

  function normalizeBubbles(bubbles) {
    return {
      escapeKey: typeof bubbles === "boolean" ? bubbles : bubbles?.escapeKey ?? false,
      outsidePress: typeof bubbles === "boolean" ? bubbles : bubbles?.outsidePress ?? true,
    };
  }

  function useDismiss(options) {
    const {
      floating,
      onOpenChange,
      escapeKey = true,
      outsidePress = true,
      outsidePressEvent = "sloppy",
      referencePress = false,
    } = options;
    const { reference } = options;
    const references = (reference instanceof Element ? [reference] : [...(reference || [])]).filter(Boolean);
    const bubbles = normalizeBubbles(options.bubbles);
    const self = { floating, bubbles, active: true };

    let pressStartedInside = false;
    let pressStartPrevented = false;
    // Ignore only the very next outside click after dragging from inside to outside.
    let suppressNextOutsideClick = false;
    let currentPointerType = "";
    let touchState = null;
    let cancelDismissOnEndTimer = 0;
    let preventedPressSuppressionTimer = 0;

    const read = (value) => (typeof value === "function" ? value() : value);

    function hasBlockingChild(bubbleKey) {
      for (const other of instances) {
        if (other !== self && withinTree(floating, other.floating) && !other.bubbles[bubbleKey]) return true;
      }
      return false;
    }

    function isEventWithinOwnElements(event) {
      const target = getTarget(event);
      return contains(floating, target) || references.some((reference) => contains(reference, target));
    }

    function close(reason, event) {
      return self.active && onOpenChange(false, reason, event);
    }

    function closeOnEscapeKeyDown(event) {
      if (!self.active || !read(escapeKey) || event.key !== "Escape") return;
      if (isComposing) return;
      if (!bubbles.escapeKey && hasBlockingChild("escapeKey")) return;
      if (close("escape-key", event)) event.preventDefault();
      if (!bubbles.escapeKey) event.stopPropagation();
    }

    // The popup's own press handlers (the source's floating props).
    function markPressStartedInside(event) {
      if (event.button !== 0) return;
      // Only presses that start in the popup's DOM subtree count as inside,
      // so a nested portal does not suppress the parent's dismissal.
      if (!contains(floating, getTarget(event))) return;
      if (!pressStartedInside) {
        pressStartedInside = true;
        pressStartPrevented = false;
      }
    }

    function markInsidePressStartPrevented(event) {
      if (event.defaultPrevented && pressStartedInside) pressStartPrevented = true;
    }

    function getOutsidePressEvent() {
      const type = currentPointerType === "pen" || !currentPointerType ? "mouse" : currentPointerType;
      const value = read(outsidePressEvent);
      return typeof value === "string" ? value : value[type];
    }

    function shouldIgnoreEvent(event) {
      const mode = getOutsidePressEvent();
      return (mode === "intentional" && event.type !== "click") || (mode === "sloppy" && event.type === "click");
    }

    function suppressImmediateOutsideClickAfterPreventedStart() {
      suppressNextOutsideClick = true;
      clearTimeout(preventedPressSuppressionTimer);
      preventedPressSuppressionTimer = setTimeout(() => {
        suppressNextOutsideClick = false;
      }, 0);
    }

    function resetPressStartState() {
      pressStartedInside = false;
      pressStartPrevented = false;
    }

    function closeOnPressOutside(event) {
      if (!self.active) return;
      if (shouldIgnoreEvent(event)) {
        // A new press began outside the popup and its trigger. Clear any
        // leftover drag-out suppression so this press's click can dismiss.
        if (event.type !== "click" && !isEventWithinOwnElements(event)) {
          clearTimeout(preventedPressSuppressionTimer);
          suppressNextOutsideClick = false;
        }
        return;
      }
      const target = getTarget(event);
      // Inside the popup's tree, portaled children included.
      if (withinTree(floating, target)) return;
      // Another trigger of this popup was pressed.
      if (references.some((reference) => contains(reference, target))) return;

      // A press on a third party element injected after the popup opened:
      // its top level ancestor carries none of the data-base-ui-inert markers
      // markOthers set when it opened.
      const targetRoot = target instanceof Element ? target.getRootNode() : null;
      const isShadowRoot = typeof ShadowRoot !== "undefined" && targetRoot instanceof ShadowRoot;
      const markers = Array.from((isShadowRoot ? targetRoot : floating.ownerDocument).querySelectorAll("[data-base-ui-inert]"));
      let targetRootAncestor = target instanceof Element ? target : null;
      while (targetRootAncestor && !isLastTraversableNode(targetRootAncestor)) {
        const nextParent = targetRootAncestor.assignedSlot || targetRootAncestor.parentNode ||
          (targetRootAncestor.parentNode instanceof ShadowRoot ? targetRootAncestor.parentNode.host : null);
        if (!nextParent || isLastTraversableNode(nextParent) || !(nextParent instanceof Element)) break;
        targetRootAncestor = nextParent;
      }
      if (markers.length && target instanceof Element && !target.matches("html,body") &&
        !contains(target, floating) && markers.every((marker) => !contains(targetRootAncestor, marker))) {
        return;
      }

      // A press on a scrollbar. Touch never hits a scrollbar.
      if (target instanceof HTMLElement && !("touches" in event)) {
        const lastTraversableNode = isLastTraversableNode(target);
        const style = getComputedStyle(target);
        const scrollRe = /auto|scroll/;
        const isScrollableX = lastTraversableNode || scrollRe.test(style.overflowX);
        const isScrollableY = lastTraversableNode || scrollRe.test(style.overflowY);
        const canScrollX = isScrollableX && target.clientWidth > 0 && target.scrollWidth > target.clientWidth;
        const canScrollY = isScrollableY && target.clientHeight > 0 && target.scrollHeight > target.clientHeight;
        const isRTL = style.direction === "rtl";
        const pressedVerticalScrollbar = canScrollY &&
          (isRTL ? event.offsetX <= target.offsetWidth - target.clientWidth : event.offsetX > target.clientWidth);
        const pressedHorizontalScrollbar = canScrollX && event.offsetY > target.clientHeight;
        if (pressedVerticalScrollbar || pressedHorizontalScrollbar) return;
      }

      // In intentional mode, a press that starts inside and ends outside gets
      // one suppressed outside click.
      if (getOutsidePressEvent() === "intentional" && suppressNextOutsideClick) {
        clearTimeout(preventedPressSuppressionTimer);
        suppressNextOutsideClick = false;
        return;
      }
      if (typeof outsidePress === "function" && !outsidePress(event)) return;
      if (hasBlockingChild("outsidePress")) return;
      close("outside-press", event);
    }

    function handlePointerDown(event) {
      if (getOutsidePressEvent() !== "sloppy" || event.pointerType === "touch" || isEventWithinOwnElements(event)) return;
      closeOnPressOutside(event);
    }

    function handleTouchStart(event) {
      if (getOutsidePressEvent() !== "sloppy" || isEventWithinOwnElements(event)) return;
      const touch = event.touches[0];
      if (!touch) return;
      touchState = {
        startX: touch.clientX,
        startY: touch.clientY,
        dismissOnTouchEnd: false,
        dismissOnMouseDown: true,
      };
      clearTimeout(cancelDismissOnEndTimer);
      cancelDismissOnEndTimer = setTimeout(() => {
        if (touchState) {
          touchState.dismissOnTouchEnd = false;
          touchState.dismissOnMouseDown = false;
        }
      }, 1000);
    }

    // Runs the listener after the target's own handlers, in the bubble phase
    // of the target, like the source.
    function addTargetEventListenerOnce(event, listener) {
      const target = getTarget(event);
      if (!target) return;
      const once = () => {
        target.removeEventListener(event.type, once);
        listener(event);
      };
      target.addEventListener(event.type, once);
    }

    function handleTouchStartCapture(event) {
      currentPointerType = "touch";
      addTargetEventListenerOnce(event, handleTouchStart);
    }

    function closeOnPressOutsideCapture(event) {
      clearTimeout(cancelDismissOnEndTimer);
      if (event.type === "pointerdown") currentPointerType = event.pointerType;
      if (event.type === "mousedown" && touchState && !touchState.dismissOnMouseDown) return;
      addTargetEventListenerOnce(event, (targetEvent) => {
        if (targetEvent.type === "pointerdown") handlePointerDown(targetEvent);
        else closeOnPressOutside(targetEvent);
      });
    }

    function handlePressEndCapture(event) {
      if (!pressStartedInside) return;
      const startPrevented = pressStartPrevented;
      resetPressStartState();
      if (getOutsidePressEvent() !== "intentional") return;
      if (event.type === "pointercancel") {
        if (startPrevented) suppressImmediateOutsideClickAfterPreventedStart();
        return;
      }
      if (withinTree(floating, getTarget(event))) return;
      if (startPrevented) {
        suppressImmediateOutsideClickAfterPreventedStart();
        return;
      }
      if (typeof outsidePress === "function" && !outsidePress(event)) return;
      clearTimeout(preventedPressSuppressionTimer);
      suppressNextOutsideClick = true;
    }

    function handleTouchMove(event) {
      if (getOutsidePressEvent() !== "sloppy" || !touchState || isEventWithinOwnElements(event)) return;
      const touch = event.touches[0];
      if (!touch) return;
      const distance = Math.hypot(touch.clientX - touchState.startX, touch.clientY - touchState.startY);
      if (distance > 5) touchState.dismissOnTouchEnd = true;
      if (distance > 10) {
        closeOnPressOutside(event);
        clearTimeout(cancelDismissOnEndTimer);
        touchState = null;
      }
    }

    function handleTouchEnd(event) {
      if (getOutsidePressEvent() !== "sloppy" || !touchState || isEventWithinOwnElements(event)) return;
      if (touchState.dismissOnTouchEnd) closeOnPressOutside(event);
      clearTimeout(cancelDismissOnEndTimer);
      touchState = null;
    }

    // The reference's onPointerDown and onClick.
    function closeOnReferencePress(event) {
      if (!read(referencePress)) return;
      close("trigger-press", event);
    }

    const listeners = [
      ...references.map((reference) => [reference, "pointerdown", closeOnReferencePress]),
      ...references.map((reference) => [reference, "click", closeOnReferencePress]),
      [document, "keydown", closeOnEscapeKeyDown],
      ...references.map((reference) => [reference, "keydown", closeOnEscapeKeyDown]),
      [floating, "keydown", closeOnEscapeKeyDown],
      [floating, "pointerdown", markPressStartedInside, true],
      [floating, "mousedown", markPressStartedInside, true],
      [floating, "pointerdown", markInsidePressStartPrevented],
      [floating, "mousedown", markInsidePressStartPrevented],
    ];
    if (outsidePress !== false) {
      listeners.push(
        [document, "click", closeOnPressOutsideCapture, true],
        [document, "pointerdown", closeOnPressOutsideCapture, true],
        [document, "pointerup", handlePressEndCapture, true],
        [document, "pointercancel", handlePressEndCapture, true],
        [document, "mousedown", closeOnPressOutsideCapture, true],
        [document, "mouseup", handlePressEndCapture, true],
        [document, "touchstart", handleTouchStartCapture, true],
        [document, "touchmove", (event) => addTargetEventListenerOnce(event, handleTouchMove), true],
        [document, "touchend", (event) => addTargetEventListenerOnce(event, handleTouchEnd), true],
      );
    }
    listeners.forEach(([target, type, listener, capture]) => target.addEventListener(type, listener, !!capture));
    instances.add(self);

    return function cleanup() {
      if (!self.active) return;
      self.active = false;
      instances.delete(self);
      listeners.forEach(([target, type, listener, capture]) => target.removeEventListener(type, listener, !!capture));
      clearTimeout(cancelDismissOnEndTimer);
      clearTimeout(preventedPressSuppressionTimer);
    };
  }

  window.templ = window.templ || {};
  window.templ.dismiss = { useDismiss };
})();

// components/baseui/use_focus.js
// Port of @base-ui/react floating-ui-react/hooks/useFocus.ts (1.6.0). Opens
// a popup while its trigger has visible focus, like CSS :focus-visible.
//
//   const focus = window.templ.focus.useFocus(trigger, context, options)
//   focus.openChange(open, reason)   after every open change, the store's openchange
//   focus.cleanup()
//
// context is the floating root context as in use_hover.js: isOpen(),
// onOpenChange(open, reason, event), domReference(), floating(), triggers().
// Options: enabled() and delay (ms or a function).
(function () {
  "use strict";

  const t = () => window.templ.tabbable;
  const TYPEABLE_SELECTOR = "input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])";
  const isMacSafari = /Mac/.test(navigator.platform) && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);

  function matchesFocusVisible(element) {
    try {
      return element.matches(":focus-visible");
    } catch {
      return true;
    }
  }

  function isInsideEnabledTrigger(target, triggers) {
    if (!(target instanceof Element)) return false;
    const trigger = triggers.find((element) => t().contains(element, target));
    return !!trigger && !trigger.hasAttribute("data-trigger-disabled");
  }

  function useFocus(trigger, context, options = {}) {
    const { enabled = () => true, delay } = options;
    const win = trigger.ownerDocument.defaultView;
    let blockFocus = false;
    // The reference blocked from reopening after an Escape or press dismissal.
    let blockedReference = null;
    let keyboardModality = true;
    let timeout = 0;
    const startTimeout = (ms, fn) => {
      clearTimeout(timeout);
      timeout = setTimeout(fn, ms);
    };

    // Focus that stays on a closed trigger while the window loses it does
    // not open the popup when the window comes back.
    function onWindowBlur() {
      const reference = context.domReference();
      if (!context.isOpen() && reference === t().activeElement(reference.ownerDocument)) blockFocus = true;
    }
    const onKeyDown = () => {
      keyboardModality = true;
    };
    const onPointerDown = () => {
      keyboardModality = false;
    };

    function resetBlockedFocus() {
      blockFocus = false;
      blockedReference = null;
    }

    function onFocus(event) {
      if (!enabled()) return;
      const focusTarget = event.currentTarget;
      if (blockFocus) {
        if (blockedReference === focusTarget) return;
        resetBlockedFocus();
      }
      const target = event.target;
      if (target instanceof Element) {
        // Safari does not match :focus-visible when the focus came from
        // outside the document.
        if (isMacSafari && !event.relatedTarget) {
          if (!keyboardModality && !target.matches(TYPEABLE_SELECTOR)) return;
        } else if (!matchesFocusVisible(target)) {
          return;
        }
      }
      const movedFromOtherEnabledTrigger = isInsideEnabledTrigger(event.relatedTarget, context.triggers());
      const delayValue = typeof delay === "function" ? delay() : delay;
      if ((context.isOpen() && movedFromOtherEnabledTrigger) || delayValue === 0 || delayValue === undefined) {
        context.onOpenChange(true, "trigger-focus", event);
        return;
      }
      startTimeout(delayValue, () => {
        if (blockFocus) return;
        context.onOpenChange(true, "trigger-focus", event);
      });
    }

    function onBlur(event) {
      if (!enabled()) return;
      resetBlockedFocus();
      const relatedTarget = event.relatedTarget;
      // Moving to a non modal focus manager's portal guard, focus goes into
      // the popup right after.
      const movedToFocusGuard = relatedTarget instanceof Element &&
        relatedTarget.hasAttribute("data-base-ui-focus-guard") && relatedTarget.getAttribute("data-type") === "outside";
      // Waits for the window blur listener.
      startTimeout(0, () => {
        const reference = context.domReference();
        const activeEl = t().activeElement(reference.ownerDocument);
        // Focus left the page: keep it open.
        if (!relatedTarget && activeEl === reference) return;
        // A click into the popup keeps it open.
        if (t().contains(context.floating(), activeEl) || t().contains(reference, activeEl) || movedToFocusGuard) return;
        // Another trigger's focus handler takes over.
        if (isInsideEnabledTrigger(relatedTarget ?? activeEl, context.triggers())) return;
        context.onOpenChange(false, "trigger-focus", event);
      });
    }

    trigger.addEventListener("mouseleave", resetBlockedFocus);
    trigger.addEventListener("focusin", onFocus);
    trigger.addEventListener("focusout", onBlur);
    win.addEventListener("blur", onWindowBlur);
    if (isMacSafari) {
      win.addEventListener("keydown", onKeyDown, true);
      win.addEventListener("pointerdown", onPointerDown, true);
    }

    return {
      // The source's openchange listener: a close by pressing the trigger or
      // by Escape blocks the focus from reopening it.
      openChange(open, reason) {
        if (reason === "trigger-press" || reason === "escape-key") {
          blockedReference = context.domReference();
          blockFocus = true;
        }
      },
      cleanup() {
        clearTimeout(timeout);
        trigger.removeEventListener("mouseleave", resetBlockedFocus);
        trigger.removeEventListener("focusin", onFocus);
        trigger.removeEventListener("focusout", onBlur);
        win.removeEventListener("blur", onWindowBlur);
        win.removeEventListener("keydown", onKeyDown, true);
        win.removeEventListener("pointerdown", onPointerDown, true);
      },
    };
  }

  window.templ = window.templ || {};
  window.templ.focus = { useFocus };
})();

// components/baseui/use_hover.js
// Port of @base-ui/react floating-ui-react hooks/useHoverReferenceInteraction.ts,
// hooks/useHoverFloatingInteraction.ts, hooks/useHoverInteractionSharedState.ts,
// hooks/useHoverShared.ts and safePolygon.ts (1.6.0). Opens a popup while
// the pointer rests on its trigger and closes it when the pointer leaves
// both, through the safe triangle toward the popup.
//
//   const hover = window.templ.hover.createHoverInteraction(context)
//   const cleanup = window.templ.hover.useHoverReferenceInteraction(trigger, hover, options)
//   const cleanup = window.templ.hover.useHoverFloatingInteraction(hover, options)
//   hover.openChange(open, reason)   after every open change, the store's openchange
//   hover.dispose()                  when the component unmounts
//
// context is the floating root context, as functions:
//   isOpen()                      open
//   onOpenChange(open, reason, event)   store.setOpen
//   openEventType()               the type of the event that opened it, or null
//   domReference()                the active trigger
//   floating()                    the positioner while mounted, else null
//   placement()                   the rendered side, like "right"
//   triggers()                    every trigger element
//   parentFloating()              the floating element of the parent node, or null
//
// Reference options: enabled(), delay (number, { open, close } or fn),
// handleClose (safePolygon()), mouseOnly, restMs (number or fn), move,
// isClosing(), shouldOpen().
// Floating options: enabled(), closeDelay (number or fn).
//
// The floating tree is every open hover context: a child is one whose
// floating element lies inside this one's tree, see use_dismiss.js.
(function () {
  "use strict";

  const t = () => window.templ.tabbable;
  const TYPEABLE_SELECTOR = "input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])";

  // @base-ui/utils/useTimeout's Timeout.
  class Timeout {
    constructor() {
      this.id = 0;
    }
    start(delay, fn) {
      this.clear();
      this.id = setTimeout(() => {
        this.id = 0;
        fn();
      }, delay);
    }
    isStarted() {
      return this.id !== 0;
    }
    clear() {
      clearTimeout(this.id);
      this.id = 0;
    }
  }

  // The React tree pendant: up through the DOM, and from a portaled node to
  // where it was declared.
  function withinTree(root, target) {
    for (let node = target; node; node = window.templ.portal.treeParent(node)) {
      if (node === root) return true;
    }
    return false;
  }

  // ----- the floating tree ---------------------------------------------------

  const contexts = new Set();
  const closedListeners = new Set();

  // getNodeChildren: the open descendants of a floating element.
  function openChildrenOf(floating) {
    if (!floating) return [];
    return [...contexts].filter((other) => {
      const otherFloating = other.floating();
      return otherFloating && otherFloating !== floating && other.isOpen() && withinTree(floating, otherFloating);
    });
  }

  function emitClosed(event) {
    [...closedListeners].forEach((listener) => listener(event));
  }

  // ----- useHoverShared.ts ---------------------------------------------------

  const isMouseLikePointerType = (pointerType) => ["mouse", "pen", "", undefined].includes(pointerType);

  function resolveValue(value, pointerType) {
    if (pointerType != null && !isMouseLikePointerType(pointerType)) return 0;
    return typeof value === "function" ? value() : value;
  }

  function getDelay(value, prop, pointerType) {
    const result = resolveValue(value, pointerType);
    return typeof result === "number" ? result : result?.[prop];
  }

  function getRestMs(value) {
    return typeof value === "function" ? value() : value;
  }

  function isClickLikeOpenEvent(openEventType, interactedInside) {
    return interactedInside || openEventType === "click" || openEventType === "mousedown";
  }

  function isHoverOpenEvent(openEventType) {
    return !!openEventType?.includes("mouse") && openEventType !== "mousedown";
  }

  function isInsideEnabledTrigger(target, triggers) {
    if (!(target instanceof Element)) return false;
    const trigger = triggers.find((element) => t().contains(element, target));
    return !!trigger && !trigger.hasAttribute("data-trigger-disabled");
  }

  function isInteractiveElement(element) {
    return element?.closest?.(`button,a[href],[role="button"],select,[tabindex]:not([tabindex="-1"]),${TYPEABLE_SELECTOR}`) != null;
  }

  // ----- useHoverInteractionSharedState.ts -----------------------------------

  const pointerEventsMutationOwnerByScopeElement = new WeakMap();

  function clearSafePolygonPointerEventsMutation(instance) {
    if (!instance.performedPointerEventsMutation) return;
    const scopeElement = instance.pointerEventsScopeElement;
    if (scopeElement && pointerEventsMutationOwnerByScopeElement.get(scopeElement) === instance) {
      instance.pointerEventsScopeElement?.style.removeProperty("pointer-events");
      instance.pointerEventsReferenceElement?.style.removeProperty("pointer-events");
      instance.pointerEventsFloatingElement?.style.removeProperty("pointer-events");
      pointerEventsMutationOwnerByScopeElement.delete(scopeElement);
    }
    instance.performedPointerEventsMutation = false;
    instance.pointerEventsScopeElement = null;
    instance.pointerEventsReferenceElement = null;
    instance.pointerEventsFloatingElement = null;
  }

  function applySafePolygonPointerEventsMutation(instance, { scopeElement, referenceElement, floatingElement }) {
    const existingOwner = pointerEventsMutationOwnerByScopeElement.get(scopeElement);
    if (existingOwner && existingOwner !== instance) clearSafePolygonPointerEventsMutation(existingOwner);
    clearSafePolygonPointerEventsMutation(instance);
    instance.performedPointerEventsMutation = true;
    instance.pointerEventsScopeElement = scopeElement;
    instance.pointerEventsReferenceElement = referenceElement;
    instance.pointerEventsFloatingElement = floatingElement;
    pointerEventsMutationOwnerByScopeElement.set(scopeElement, instance);
    scopeElement.style.pointerEvents = "none";
    referenceElement.style.pointerEvents = "auto";
    floatingElement.style.pointerEvents = "auto";
  }

  // The HoverInteraction instance, shared by the reference and the floating
  // interaction of one popup, with the context it belongs to.
  function createHoverInteraction(context) {
    const openChangeListeners = new Set();
    const instance = {
      context,
      pointerType: undefined,
      interactedInside: false,
      handler: undefined,
      blockMouseMove: true,
      performedPointerEventsMutation: false,
      pointerEventsScopeElement: null,
      pointerEventsReferenceElement: null,
      pointerEventsFloatingElement: null,
      restTimeoutPending: false,
      openChangeTimeout: new Timeout(),
      restTimeout: new Timeout(),
      handleCloseOptions: undefined,
      onOpenChangeLocal: openChangeListeners,
      openChange(open, reason) {
        [...openChangeListeners].forEach((listener) => listener(open, reason));
      },
      dispose() {
        instance.openChangeTimeout.clear();
        instance.restTimeout.clear();
        contexts.delete(context);
      },
    };
    contexts.add(context);
    return instance;
  }

  // ----- useHoverReferenceInteraction.ts --------------------------------------

  function useHoverReferenceInteraction(trigger, instance, options = {}) {
    const {
      enabled = () => true,
      delay = 0,
      handleClose = null,
      mouseOnly = false,
      restMs = 0,
      move = true,
      isClosing,
      shouldOpen: shouldOpenProp,
    } = options;
    const context = instance.context;
    const doc = trigger.ownerDocument;
    let isHoverCloseActive = false;
    const cleanups = [];
    const on = (target, type, listener, opts) => {
      target.addEventListener(type, listener, opts);
      cleanups.push(() => target.removeEventListener(type, listener, opts));
    };

    const clickLike = () => isClickLikeOpenEvent(context.openEventType(), instance.interactedInside);
    const checkShouldOpen = () => shouldOpenProp?.() !== false;
    const isActiveTrigger = () => context.domReference() === trigger;

    function isOverInactiveTrigger(currentDomReference, currentTarget, target) {
      const allTriggers = context.triggers();
      if (allTriggers.includes(currentTarget)) {
        return !currentDomReference || !t().contains(currentDomReference, currentTarget);
      }
      if (!(target instanceof Element)) return false;
      return allTriggers.some((element) => t().contains(element, target)) &&
        (!currentDomReference || !t().contains(currentDomReference, target));
    }

    function cleanupMouseMoveHandler() {
      if (!instance.handler) return;
      doc.removeEventListener("mousemove", instance.handler);
      instance.handler = undefined;
    }

    const clearPointerEvents = () => clearSafePolygonPointerEventsMutation(instance);

    instance.handleCloseOptions = handleClose?.__options;

    // When closing before opening, clear the delay timeouts to cancel it
    // from showing.
    function onOpenChangeLocal(open, reason) {
      if (!open) {
        isHoverCloseActive = reason === "trigger-hover";
        cleanupMouseMoveHandler();
        instance.openChangeTimeout.clear();
        instance.restTimeout.clear();
        instance.blockMouseMove = true;
        instance.restTimeoutPending = false;
      } else {
        isHoverCloseActive = false;
      }
    }
    instance.onOpenChangeLocal.add(onOpenChangeLocal);
    cleanups.push(() => instance.onOpenChangeLocal.delete(onOpenChangeLocal));

    function setOpen(open, event) {
      context.onOpenChange(open, "trigger-hover", event);
    }

    function closeWithDelay(event, runElseBranch = true) {
      const closeDelay = getDelay(delay, "close", instance.pointerType);
      if (closeDelay) {
        instance.openChangeTimeout.start(closeDelay, () => {
          setOpen(false, event);
          emitClosed(event);
        });
      } else if (runElseBranch) {
        instance.openChangeTimeout.clear();
        setOpen(false, event);
        emitClosed(event);
      }
    }

    function onMouseEnter(event) {
      if (!enabled()) return;
      instance.openChangeTimeout.clear();
      instance.blockMouseMove = false;
      if (mouseOnly && !isMouseLikePointerType(instance.pointerType)) return;
      // Only a rest delay is set, with no fallback delay: onMouseMove opens.
      const restMsValue = getRestMs(restMs);
      const openDelay = getDelay(delay, "open", instance.pointerType);
      const currentDomReference = context.domReference();
      const triggerNode = trigger;
      const isOverInactive = isOverInactiveTrigger(currentDomReference, triggerNode, event.target);
      const isOpen = context.isOpen();
      const isInClosingTransition = isClosing?.() ?? false;
      const isHoverCloseTransition = !isOpen && isInClosingTransition && isHoverCloseActive;
      const isReenteringSameTriggerDuringCloseTransition = !isOverInactive && currentDomReference instanceof Element &&
        t().contains(currentDomReference, triggerNode) && isHoverCloseTransition;
      const isRestOnlyDelay = restMsValue > 0 && !openDelay;
      const shouldOpenImmediately = (isOverInactive && (isOpen || isHoverCloseTransition)) || isReenteringSameTriggerDuringCloseTransition;
      const shouldOpen = !isOpen || isOverInactive;
      // Moving between triggers while open, or back during a hover close,
      // opens at once.
      if (shouldOpenImmediately) {
        if (checkShouldOpen()) setOpen(true, event);
        return;
      }
      if (isRestOnlyDelay) return;
      if (openDelay) {
        instance.openChangeTimeout.start(openDelay, () => {
          if (shouldOpen && checkShouldOpen()) setOpen(true, event);
        });
      } else if (shouldOpen && checkShouldOpen()) {
        setOpen(true, event);
      }
    }

    function onMouseLeave(event) {
      if (!enabled()) return;
      if (clickLike()) {
        clearPointerEvents();
        return;
      }
      cleanupMouseMoveHandler();
      instance.restTimeout.clear();
      instance.restTimeoutPending = false;
      if (isInsideEnabledTrigger(event.relatedTarget, context.triggers())) return;
      if (handleClose) {
        if (!context.isOpen()) instance.openChangeTimeout.clear();
        const currentTrigger = trigger;
        instance.handler = handleClose({
          x: event.clientX,
          y: event.clientY,
          placement: context.placement(),
          elements: { domReference: context.domReference(), floating: context.floating() },
          hasOpenChild: () => openChildrenOf(context.floating()).length > 0,
          onClose() {
            clearPointerEvents();
            cleanupMouseMoveHandler();
            if (enabled() && !clickLike() && currentTrigger === context.domReference()) closeWithDelay(event, true);
          },
        });
        doc.addEventListener("mousemove", instance.handler);
        instance.handler(event);
        return;
      }
      const shouldClose = instance.pointerType === "touch" ? !t().contains(context.floating(), event.relatedTarget) : true;
      if (shouldClose) closeWithDelay(event);
    }

    // The trigger's props.
    function setPointerRef(event) {
      instance.pointerType = event.pointerType;
    }

    function onMouseMove(event) {
      if (!enabled()) return;
      const currentDomReference = context.domReference();
      const currentOpen = context.isOpen();
      const isOverInactive = isOverInactiveTrigger(currentDomReference, trigger, event.target);
      if (mouseOnly && !isMouseLikePointerType(instance.pointerType)) return;
      if (currentOpen && isOverInactive && instance.handleCloseOptions?.blockPointerEvents) {
        const floatingElement = context.floating();
        if (floatingElement) {
          applySafePolygonPointerEventsMutation(instance, {
            scopeElement: instance.handleCloseOptions?.getScope?.() ?? doc.body,
            referenceElement: trigger,
            floatingElement,
          });
        }
      }
      const restMsValue = getRestMs(restMs);
      if ((currentOpen && !isOverInactive) || restMsValue === 0) return;
      if (!isOverInactive && instance.restTimeoutPending && event.movementX ** 2 + event.movementY ** 2 < 2) return;
      instance.restTimeout.clear();
      function handleMouseMove() {
        instance.restTimeoutPending = false;
        // A delayed hover open does not override a click like open that
        // happened while the delay was pending.
        if (clickLike()) return;
        const latestOpen = context.isOpen();
        if (!instance.blockMouseMove && (!latestOpen || isOverInactive) && checkShouldOpen()) setOpen(true, event);
      }
      if (instance.pointerType === "touch" || (isOverInactive && currentOpen)) {
        handleMouseMove();
      } else {
        instance.restTimeoutPending = true;
        instance.restTimeout.start(restMsValue, handleMouseMove);
      }
    }

    on(trigger, "pointerdown", setPointerRef);
    on(trigger, "pointerenter", setPointerRef);
    on(trigger, "mousemove", onMouseMove);
    if (move) on(trigger, "mousemove", onMouseEnter, { once: true });
    on(trigger, "mouseenter", onMouseEnter);
    on(trigger, "mouseleave", onMouseLeave);
    return () => {
      cleanupMouseMoveHandler();
      cleanups.splice(0).forEach((cleanup) => cleanup());
      if (isActiveTrigger()) instance.handleCloseOptions = undefined;
    };
  }

  // ----- useHoverFloatingInteraction.ts ---------------------------------------

  function useHoverFloatingInteraction(instance, options = {}) {
    const { enabled = () => true, closeDelay = 0 } = options;
    const context = instance.context;
    const childClosedTimeout = new Timeout();
    const cleanups = [];
    let listening = null;

    const clickLike = () => isClickLikeOpenEvent(context.openEventType(), instance.interactedInside);
    const isHoverOpen = () => isHoverOpenEvent(context.openEventType());
    const clearPointerEvents = () => clearSafePolygonPointerEventsMutation(instance);

    // The source's layout effects on open.
    function onOpenChangeLocal(open) {
      if (!open) {
        instance.pointerType = undefined;
        instance.restTimeoutPending = false;
        instance.interactedInside = false;
        clearPointerEvents();
        return;
      }
      const reference = context.domReference();
      const floating = context.floating();
      if (!enabled() || !instance.handleCloseOptions?.blockPointerEvents || !isHoverOpen() || !(reference instanceof Element) || !floating) return;
      const parentFloating = context.parentFloating();
      if (parentFloating) parentFloating.style.pointerEvents = "";
      // A cached scope or parent that is the floating element itself would
      // not shield the sibling items in the parent menu.
      const cachedScopeElement = instance.pointerEventsScopeElement !== floating ? instance.pointerEventsScopeElement : null;
      const parentScopeElement = parentFloating !== floating ? parentFloating : null;
      const scopeElement = instance.handleCloseOptions?.getScope?.() ?? cachedScopeElement ?? parentScopeElement ??
        reference.closest("[data-rootownerid]") ?? floating.ownerDocument.body;
      applySafePolygonPointerEventsMutation(instance, { scopeElement, referenceElement: reference, floatingElement: floating });
    }
    instance.onOpenChangeLocal.add(onOpenChangeLocal);
    cleanups.push(() => instance.onOpenChangeLocal.delete(onOpenChangeLocal));

    function hasParentChildren() {
      return openChildrenOf(context.parentFloating()).length > 0;
    }

    function setClosed(event) {
      context.onOpenChange(false, "trigger-hover", event);
      emitClosed(event);
    }

    function closeWithDelay(event) {
      const delay = getDelay(closeDelay, "close", instance.pointerType);
      if (delay) {
        instance.openChangeTimeout.start(delay, () => setClosed(event));
      } else {
        instance.openChangeTimeout.clear();
        setClosed(event);
      }
    }

    function handleInteractInside(event) {
      if (!enabled()) return;
      const target = event.target;
      if (!isInteractiveElement(target)) {
        instance.interactedInside = false;
        return;
      }
      instance.interactedInside = target?.closest("[aria-haspopup]") != null;
    }

    function stopListening() {
      if (listening) closedListeners.delete(listening);
      listening = null;
    }

    // A child closed, maybe because the pointer moved into this parent: the
    // mouseenter gets a chance to fire first.
    function onNodeClosed(event) {
      if (!context.parentFloating() || hasParentChildren()) return;
      childClosedTimeout.start(0, () => {
        stopListening();
        setClosed(event);
      });
    }

    function onFloatingMouseEnter() {
      if (!enabled()) return;
      instance.openChangeTimeout.clear();
      childClosedTimeout.clear();
      stopListening();
      clearPointerEvents();
    }

    function onFloatingMouseLeave(event) {
      if (!enabled()) return;
      if (hasParentChildren()) {
        stopListening();
        listening = onNodeClosed;
        closedListeners.add(listening);
        return;
      }
      // Leaving toward another trigger moves the popup instead.
      if (isInsideEnabledTrigger(event.relatedTarget, context.triggers())) return;
      const relatedTarget = event.relatedTarget;
      const isMovingIntoDescendantFloating = relatedTarget instanceof Element &&
        openChildrenOf(context.floating()).some((child) => t().contains(child.floating(), relatedTarget));
      if (isMovingIntoDescendantFloating) return;
      // An active safePolygon handler decides the close.
      if (instance.handler) {
        instance.handler(event);
        return;
      }
      clearPointerEvents();
      if (isHoverOpen() && !clickLike()) closeWithDelay(event);
    }

    // The floating element mounts on open, so the listeners follow it.
    let floating = null;
    function attach() {
      const next = context.floating();
      if (next === floating) return;
      detach();
      floating = next;
      if (!floating) return;
      floating.addEventListener("mouseenter", onFloatingMouseEnter);
      floating.addEventListener("mouseleave", onFloatingMouseLeave);
      floating.addEventListener("pointerdown", handleInteractInside, true);
    }
    function detach() {
      if (!floating) return;
      floating.removeEventListener("mouseenter", onFloatingMouseEnter);
      floating.removeEventListener("mouseleave", onFloatingMouseLeave);
      floating.removeEventListener("pointerdown", handleInteractInside, true);
      floating = null;
    }
    const onOpenAttach = (open) => {
      if (open) attach();
    };
    instance.onOpenChangeLocal.add(onOpenAttach);
    cleanups.push(() => instance.onOpenChangeLocal.delete(onOpenAttach));
    attach();

    return () => {
      detach();
      stopListening();
      childClosedTimeout.clear();
      clearPointerEvents();
      cleanups.splice(0).forEach((cleanup) => cleanup());
    };
  }

  // ----- safePolygon.ts ------------------------------------------------------

  const CURSOR_SPEED_THRESHOLD = 0.1;
  const CURSOR_SPEED_THRESHOLD_SQUARED = CURSOR_SPEED_THRESHOLD * CURSOR_SPEED_THRESHOLD;
  const POLYGON_BUFFER = 0.5;

  function hasIntersectingEdge(pointX, pointY, xi, yi, xj, yj) {
    return yi >= pointY !== yj >= pointY && pointX <= ((xj - xi) * (pointY - yi)) / (yj - yi) + xi;
  }

  function isPointInQuadrilateral(pointX, pointY, x1, y1, x2, y2, x3, y3, x4, y4) {
    let isInsideValue = false;
    if (hasIntersectingEdge(pointX, pointY, x1, y1, x2, y2)) isInsideValue = !isInsideValue;
    if (hasIntersectingEdge(pointX, pointY, x2, y2, x3, y3)) isInsideValue = !isInsideValue;
    if (hasIntersectingEdge(pointX, pointY, x3, y3, x4, y4)) isInsideValue = !isInsideValue;
    if (hasIntersectingEdge(pointX, pointY, x4, y4, x1, y1)) isInsideValue = !isInsideValue;
    return isInsideValue;
  }

  function isInsideRect(pointX, pointY, rect) {
    return pointX >= rect.x && pointX <= rect.x + rect.width && pointY >= rect.y && pointY <= rect.y + rect.height;
  }

  function isInsideAxisAlignedRect(pointX, pointY, x1, y1, x2, y2) {
    return pointX >= Math.min(x1, x2) && pointX <= Math.max(x1, x2) && pointY >= Math.min(y1, y2) && pointY <= Math.max(y1, y2);
  }

  // A safe area the pointer can cross from the trigger to the popup without
  // closing it.
  function safePolygon(options = {}) {
    const { blockPointerEvents = false } = options;
    const timeout = new Timeout();
    const fn = ({ x, y, placement, elements, onClose, hasOpenChild }) => {
      const side = placement?.split("-")[0];
      let hasLanded = false;
      let lastX = null;
      let lastY = null;
      let lastCursorTime = performance.now();

      function isCursorMovingSlowly(nextX, nextY) {
        const currentTime = performance.now();
        const elapsedTime = currentTime - lastCursorTime;
        if (lastX === null || lastY === null || elapsedTime === 0) {
          lastX = nextX;
          lastY = nextY;
          lastCursorTime = currentTime;
          return false;
        }
        const deltaX = nextX - lastX;
        const deltaY = nextY - lastY;
        const distanceSquared = deltaX * deltaX + deltaY * deltaY;
        const thresholdSquared = elapsedTime * elapsedTime * CURSOR_SPEED_THRESHOLD_SQUARED;
        lastX = nextX;
        lastY = nextY;
        lastCursorTime = currentTime;
        return distanceSquared < thresholdSquared;
      }

      function close() {
        timeout.clear();
        onClose();
      }

      return function onMouseMove(event) {
        timeout.clear();
        const domReference = elements.domReference;
        const floating = elements.floating;
        if (!domReference || !floating || side == null || x == null || y == null) return;
        const { clientX, clientY } = event;
        const target = event.target;
        const isLeave = event.type === "mouseleave";
        const isOverFloatingEl = t().contains(floating, target);
        const isOverReferenceEl = t().contains(domReference, target);
        if (isOverFloatingEl) {
          hasLanded = true;
          if (!isLeave) return;
        }
        if (isOverReferenceEl) {
          hasLanded = false;
          if (!isLeave) {
            hasLanded = true;
            return;
          }
        }
        // An overlapping popup would get stuck in an open close loop
        // (floating-ui/floating-ui#1910).
        if (isLeave && event.relatedTarget instanceof Element && t().contains(floating, event.relatedTarget)) return;
        const closeIfNoOpenChild = () => {
          if (!hasOpenChild()) close();
        };
        // A nested child is open: abort.
        if (hasOpenChild()) return;
        const refRect = domReference.getBoundingClientRect();
        const rect = floating.getBoundingClientRect();
        const cursorLeaveFromRight = x > rect.right - rect.width / 2;
        const cursorLeaveFromBottom = y > rect.bottom - rect.height / 2;
        const isFloatingWider = rect.width > refRect.width;
        const isFloatingTaller = rect.height > refRect.height;
        const left = (isFloatingWider ? refRect : rect).left;
        const right = (isFloatingWider ? refRect : rect).right;
        const top = (isFloatingTaller ? refRect : rect).top;
        const bottom = (isFloatingTaller ? refRect : rect).bottom;
        // Leaving from the opposite side closes. 1 absorbs rounding errors.
        if ((side === "top" && y >= refRect.bottom - 1) || (side === "bottom" && y <= refRect.top + 1) ||
          (side === "left" && x >= refRect.right - 1) || (side === "right" && x <= refRect.left + 1)) {
          closeIfNoOpenChild();
          return;
        }
        // The rectangular trough between the two elements always stays open.
        let isInsideTroughRect = false;
        switch (side) {
          case "top":
            isInsideTroughRect = isInsideAxisAlignedRect(clientX, clientY, left, refRect.top + 1, right, rect.bottom - 1);
            break;
          case "bottom":
            isInsideTroughRect = isInsideAxisAlignedRect(clientX, clientY, left, rect.top + 1, right, refRect.bottom - 1);
            break;
          case "left":
            isInsideTroughRect = isInsideAxisAlignedRect(clientX, clientY, rect.right - 1, bottom, refRect.left + 1, top);
            break;
          case "right":
            isInsideTroughRect = isInsideAxisAlignedRect(clientX, clientY, refRect.right - 1, bottom, rect.left + 1, top);
            break;
          default:
        }
        if (isInsideTroughRect) return;
        if (hasLanded && !isInsideRect(clientX, clientY, refRect)) {
          closeIfNoOpenChild();
          return;
        }
        if (!isLeave && isCursorMovingSlowly(clientX, clientY)) {
          closeIfNoOpenChild();
          return;
        }
        let isInsidePolygon = false;
        switch (side) {
          case "top": {
            const cursorXOffset = isFloatingWider ? POLYGON_BUFFER / 2 : POLYGON_BUFFER * 4;
            const cursorPointOneX = isFloatingWider ? x + cursorXOffset : cursorLeaveFromRight ? x + cursorXOffset : x - cursorXOffset;
            const cursorPointTwoX = isFloatingWider ? x - cursorXOffset : cursorLeaveFromRight ? x + cursorXOffset : x - cursorXOffset;
            const cursorPointY = y + POLYGON_BUFFER + 1;
            const commonYLeft = cursorLeaveFromRight ? rect.bottom - POLYGON_BUFFER : isFloatingWider ? rect.bottom - POLYGON_BUFFER : rect.top;
            const commonYRight = cursorLeaveFromRight ? (isFloatingWider ? rect.bottom - POLYGON_BUFFER : rect.top) : rect.bottom - POLYGON_BUFFER;
            isInsidePolygon = isPointInQuadrilateral(clientX, clientY, cursorPointOneX, cursorPointY, cursorPointTwoX, cursorPointY, rect.left, commonYLeft, rect.right, commonYRight);
            break;
          }
          case "bottom": {
            const cursorXOffset = isFloatingWider ? POLYGON_BUFFER / 2 : POLYGON_BUFFER * 4;
            const cursorPointOneX = isFloatingWider ? x + cursorXOffset : cursorLeaveFromRight ? x + cursorXOffset : x - cursorXOffset;
            const cursorPointTwoX = isFloatingWider ? x - cursorXOffset : cursorLeaveFromRight ? x + cursorXOffset : x - cursorXOffset;
            const cursorPointY = y - POLYGON_BUFFER;
            const commonYLeft = cursorLeaveFromRight ? rect.top + POLYGON_BUFFER : isFloatingWider ? rect.top + POLYGON_BUFFER : rect.bottom;
            const commonYRight = cursorLeaveFromRight ? (isFloatingWider ? rect.top + POLYGON_BUFFER : rect.bottom) : rect.top + POLYGON_BUFFER;
            isInsidePolygon = isPointInQuadrilateral(clientX, clientY, cursorPointOneX, cursorPointY, cursorPointTwoX, cursorPointY, rect.left, commonYLeft, rect.right, commonYRight);
            break;
          }
          case "left": {
            const cursorYOffset = isFloatingTaller ? POLYGON_BUFFER / 2 : POLYGON_BUFFER * 4;
            const cursorPointOneY = isFloatingTaller ? y + cursorYOffset : cursorLeaveFromBottom ? y + cursorYOffset : y - cursorYOffset;
            const cursorPointTwoY = isFloatingTaller ? y - cursorYOffset : cursorLeaveFromBottom ? y + cursorYOffset : y - cursorYOffset;
            const cursorPointX = x + POLYGON_BUFFER + 1;
            const commonXTop = cursorLeaveFromBottom ? rect.right - POLYGON_BUFFER : isFloatingTaller ? rect.right - POLYGON_BUFFER : rect.left;
            const commonXBottom = cursorLeaveFromBottom ? (isFloatingTaller ? rect.right - POLYGON_BUFFER : rect.left) : rect.right - POLYGON_BUFFER;
            isInsidePolygon = isPointInQuadrilateral(clientX, clientY, commonXTop, rect.top, commonXBottom, rect.bottom, cursorPointX, cursorPointOneY, cursorPointX, cursorPointTwoY);
            break;
          }
          case "right": {
            const cursorYOffset = isFloatingTaller ? POLYGON_BUFFER / 2 : POLYGON_BUFFER * 4;
            const cursorPointOneY = isFloatingTaller ? y + cursorYOffset : cursorLeaveFromBottom ? y + cursorYOffset : y - cursorYOffset;
            const cursorPointTwoY = isFloatingTaller ? y - cursorYOffset : cursorLeaveFromBottom ? y + cursorYOffset : y - cursorYOffset;
            const cursorPointX = x - POLYGON_BUFFER;
            const commonXTop = cursorLeaveFromBottom ? rect.left + POLYGON_BUFFER : isFloatingTaller ? rect.left + POLYGON_BUFFER : rect.right;
            const commonXBottom = cursorLeaveFromBottom ? (isFloatingTaller ? rect.left + POLYGON_BUFFER : rect.right) : rect.left + POLYGON_BUFFER;
            isInsidePolygon = isPointInQuadrilateral(clientX, clientY, cursorPointX, cursorPointOneY, cursorPointX, cursorPointTwoY, commonXTop, rect.top, commonXBottom, rect.bottom);
            break;
          }
          default:
        }
        if (!isInsidePolygon) closeIfNoOpenChild();
        else if (!hasLanded) timeout.start(40, closeIfNoOpenChild);
      };
    };
    fn.__options = { ...options, blockPointerEvents };
    return fn;
  }

  window.templ = window.templ || {};
  window.templ.hover = {
    createHoverInteraction,
    useHoverReferenceInteraction,
    useHoverFloatingInteraction,
    safePolygon,
    applySafePolygonPointerEventsMutation,
    clearSafePolygonPointerEventsMutation,
  };
})();

// components/baseui/use_list_navigation.js
// Port of @base-ui/react floating-ui-react/hooks/useListNavigation.ts (1.6.0)
// with the list helpers of floating-ui-react/utils/composite.ts. Arrow key
// navigation of a list, with real focus or, for a combobox, virtual focus.
//
//   const nav = window.templ.listNavigation.useListNavigation(options)   when the component mounts
//   nav.open()     after the popup opened, the source's open effects
//   nav.close()    when it closes
//   nav.sync()     after the component changed its active index itself
//   nav.cleanup()  when the component unmounts
//
//   floating            the popup, the element that takes focus
//   reference           the trigger, or the input of a combobox
//   items()             the list, in order (listRef)
//   activeIndex()       the component's active index, or null
//   selectedIndex()     the selected index, or null
//   onNavigate(index, event)   sets the component's active index (null for none)
//   onOpenChange(open, reason, event)  opens on an arrow key, closes a nested list
//   isOpen()
//   loopFocus, nested, rtl, virtual, orientation, parentOrientation, allowEscape,
//   focusItemOnOpen ("auto", true, false), focusItemOnHover, openOnArrowKeyDown,
//   resetOnPointerLeave, disabledIndices (an array, a function, or undefined)
//   onVirtualFocus(item)  for virtual lists, the source's virtualfocus event
//
// Left out: grid navigation, which only a grid combobox uses.
(function () {
  "use strict";

  const t = () => window.templ.tabbable;
  const ARROW_UP = "ArrowUp";
  const ARROW_DOWN = "ArrowDown";
  const ARROW_LEFT = "ArrowLeft";
  const ARROW_RIGHT = "ArrowRight";

  function doSwitch(orientation, vertical, horizontal) {
    switch (orientation) {
      case "vertical": return vertical;
      case "horizontal": return horizontal;
      default: return vertical || horizontal;
    }
  }

  function isMainOrientationKey(key, orientation) {
    const vertical = key === ARROW_UP || key === ARROW_DOWN;
    const horizontal = key === ARROW_LEFT || key === ARROW_RIGHT;
    return doSwitch(orientation, vertical, horizontal);
  }

  function isMainOrientationToEndKey(key, orientation, rtl) {
    const vertical = key === ARROW_DOWN;
    const horizontal = rtl ? key === ARROW_LEFT : key === ARROW_RIGHT;
    return doSwitch(orientation, vertical, horizontal) || key === "Enter" || key === " " || key === "";
  }

  function isCrossOrientationOpenKey(key, orientation, rtl) {
    const vertical = rtl ? key === ARROW_LEFT : key === ARROW_RIGHT;
    const horizontal = key === ARROW_DOWN;
    return doSwitch(orientation, vertical, horizontal);
  }

  function isCrossOrientationCloseKey(key, orientation, rtl) {
    const vertical = rtl ? key === ARROW_RIGHT : key === ARROW_LEFT;
    const horizontal = key === ARROW_UP;
    if (orientation === "both") return key === "Escape";
    return doSwitch(orientation, vertical, horizontal);
  }

  // utils/composite.ts, see composite.js.
  const c = () => window.templ.composite;
  const isIndexOutOfListBounds = (...args) => c().isIndexOutOfListBounds(...args);
  const isListIndexDisabled = (...args) => c().isListIndexDisabled(...args);
  const findNonDisabledListIndex = (...args) => c().findNonDisabledListIndex(...args);
  const getMinListIndex = (...args) => c().getMinListIndex(...args);
  const getMaxListIndex = (...args) => c().getMaxListIndex(...args);

  const isTypeableCombobox = (element) => !!element && element.getAttribute("role") === "combobox" &&
    element.matches("input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])");
  const stopEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  function isVirtualClick(event) {
    if (event.pointerType === "" && event.isTrusted) return true;
    return event.detail === 0 && !event.pointerType;
  }

  function isVirtualPointerEvent(event) {
    return (event.width === 0 && event.height === 0) ||
      (event.width < 1 && event.height < 1 && event.pressure === 0 && event.detail === 0 && event.pointerType === "touch");
  }

  // ----- useListNavigation -------------------------------------------------------

  function useListNavigation(options) {
    const {
      floating,
      reference = null,
      items,
      activeIndex = () => null,
      selectedIndex = () => null,
      onNavigate: onNavigateProp = () => {},
      onOpenChange = () => {},
      isOpen,
      allowEscape = false,
      loopFocus = false,
      nested = false,
      rtl = false,
      virtual = false,
      focusItemOnOpen = "auto",
      focusItemOnHover = true,
      openOnArrowKeyDown = true,
      disabledIndices,
      orientation = "vertical",
      parentOrientation,
      resetOnPointerLeave = true,
      onVirtualFocus,
    } = options;
    const typeableComboboxReference = isTypeableCombobox(reference);
    let focusItemOnOpenState = focusItemOnOpen;
    let indexRef = selectedIndex() ?? -1;
    let key = null;
    let isPointerModality = true;
    let forceSyncFocus = false;
    let forceScrollIntoView = false;
    let focusFrame = 0;
    let cancelQueuedFocus = null;
    const cleanups = [];

    const list = () => items();
    const onNavigate = (event) => {
      onNavigateProp(indexRef === -1 ? null : indexRef, event);
      sync();
    };

    function focusItem() {
      const runFocus = (item) => {
        if (virtual) onVirtualFocus?.(item);
        else cancelQueuedFocus = window.templ.focusManager.enqueueFocus(item, { sync: forceSyncFocus, preventScroll: true });
      };
      const initialItem = list()[indexRef];
      const scrollIntoView = forceScrollIntoView;
      if (initialItem) runFocus(initialItem);
      const run = () => {
        const waitedItem = list()[indexRef] || initialItem;
        if (!waitedItem) return;
        if (!initialItem) runFocus(waitedItem);
        if (scrollIntoView || !isPointerModality) waitedItem.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      };
      if (forceSyncFocus) {
        run();
      } else {
        cancelAnimationFrame(focusFrame);
        focusFrame = requestAnimationFrame(run);
      }
    }

    // The source's effect on activeIndex: focus the active item while open.
    function sync() {
      if (!isOpen()) {
        forceSyncFocus = false;
        return;
      }
      const active = activeIndex();
      if (active == null) {
        forceSyncFocus = false;
        return;
      }
      if (!isIndexOutOfListBounds(list(), active)) {
        indexRef = active;
        focusItem();
        forceScrollIntoView = false;
      }
    }

    // The source's open effects: start at the selected item, or focus the
    // first or last item when a key or a virtual click opened the list.
    function open() {
      indexRef = selectedIndex() ?? -1;
      if (focusItemOnOpenState && selectedIndex() != null) {
        // The selected item comes into view regardless of the modality.
        forceScrollIntoView = true;
        onNavigate();
        return;
      }
      if (activeIndex() != null) {
        sync();
        return;
      }
      if (focusItemOnOpenState && (key != null || (focusItemOnOpenState === true && key == null))) {
        let runs = 0;
        const waitForListPopulated = () => {
          if (list()[0] == null) {
            if (runs < 2) (runs ? requestAnimationFrame : queueMicrotask)(waitForListPopulated);
            runs += 1;
            return;
          }
          // The first non disabled item, skipping attribute disabled ones
          // even with an empty disabledIndices (mui/base-ui#2604).
          indexRef = key == null || isMainOrientationToEndKey(key, orientation, rtl) || nested
            ? getMinListIndex(list())
            : getMaxListIndex(list());
          key = null;
          onNavigate();
        };
        waitForListPopulated();
      }
    }

    function close() {
      indexRef = -1;
      onNavigateProp(null);
      forceSyncFocus = false;
      key = null;
      focusItemOnOpenState = focusItemOnOpen;
    }

    const on = (target, type, listener, capture) => {
      if (!target) return;
      target.addEventListener(type, listener, !!capture);
      cleanups.push(() => target.removeEventListener(type, listener, !!capture));
    };

    function syncCurrentTarget(event, item) {
      if (!isOpen()) return;
      const index = list().indexOf(item);
      if (index !== -1 && (indexRef !== index || activeIndex() !== index)) {
        indexRef = index;
        onNavigate(event);
      }
    }

    function commonOnKeyDown(event) {
      isPointerModality = false;
      forceSyncFocus = true;
      // Chrome fires ArrowDown twice while composing.
      if (event.which === 229) return;
      // Animating out: ignore navigation.
      if (!isOpen() && event.currentTarget === floating) return;

      if (nested && isCrossOrientationCloseKey(event.key, orientation, rtl)) {
        // The parent navigates with this key too: let it.
        if (!isMainOrientationKey(event.key, parentOrientation)) stopEvent(event);
        onOpenChange(false, "list-navigation", event);
        if (reference instanceof HTMLElement) {
          if (virtual) onVirtualFocus?.(reference);
          else reference.focus();
        }
        return;
      }
      const currentIndex = indexRef;
      const items = list();
      const minIndex = getMinListIndex(items, disabledIndices);
      const maxIndex = getMaxListIndex(items, disabledIndices);
      if (!typeableComboboxReference) {
        if (event.key === "Home") {
          stopEvent(event);
          indexRef = minIndex;
          onNavigate(event);
        }
        if (event.key === "End") {
          stopEvent(event);
          indexRef = maxIndex;
          onNavigate(event);
        }
      }
      if (!isMainOrientationKey(event.key, orientation)) return;
      stopEvent(event);
      // No item focused: start at the end the key points to.
      if (isOpen() && !virtual && t().activeElement(event.currentTarget.ownerDocument) === event.currentTarget) {
        indexRef = isMainOrientationToEndKey(event.key, orientation, rtl) ? minIndex : maxIndex;
        onNavigate(event);
        return;
      }
      if (isMainOrientationToEndKey(event.key, orientation, rtl)) {
        if (loopFocus) {
          if (currentIndex >= maxIndex) {
            if (allowEscape && currentIndex !== items.length) {
              indexRef = -1;
            } else {
              forceSyncFocus = false;
              indexRef = minIndex;
            }
          } else {
            indexRef = findNonDisabledListIndex(items, { startingIndex: currentIndex, disabledIndices });
          }
        } else {
          indexRef = Math.min(maxIndex, findNonDisabledListIndex(items, { startingIndex: currentIndex, disabledIndices }));
        }
      } else if (loopFocus) {
        if (currentIndex <= minIndex) {
          if (allowEscape && currentIndex !== -1) {
            indexRef = items.length;
          } else {
            forceSyncFocus = false;
            indexRef = maxIndex;
          }
        } else {
          indexRef = findNonDisabledListIndex(items, { startingIndex: currentIndex, decrement: true, disabledIndices });
        }
      } else {
        indexRef = Math.max(minIndex, findNonDisabledListIndex(items, { startingIndex: currentIndex, decrement: true, disabledIndices }));
      }
      if (isIndexOutOfListBounds(items, indexRef)) indexRef = -1;
      onNavigate(event);
    }

    // The floating element's props.
    on(floating, "keydown", (event) => {
      // Shift+Tab closes a submenu. An element nested in the popup with its
      // own focus management, like a dialog opened from the menu, keeps it.
      if (event.key === "Tab" && event.shiftKey && isOpen() && !virtual) {
        if (!t().contains(floating, event.composedPath?.()[0] || event.target)) return;
        stopEvent(event);
        onOpenChange(false, "focus-out", event);
        if (reference instanceof HTMLElement) reference.focus();
        return;
      }
      commonOnKeyDown(event);
    });
    on(floating, "pointermove", () => {
      isPointerModality = true;
    });
    if (orientation !== "both") floating?.setAttribute("aria-orientation", orientation);

    // The items' props, delegated since the list changes.
    const itemOf = (target) => {
      const items = list();
      for (let node = target; node && node !== floating; node = node.parentElement) {
        if (items.includes(node)) return node;
      }
      return null;
    };
    on(floating, "focusin", (event) => {
      const item = itemOf(event.target);
      if (!item) return;
      forceSyncFocus = true;
      syncCurrentTarget(event, item);
    });
    on(floating, "click", (event) => {
      itemOf(event.target)?.focus({ preventScroll: true });
    });
    on(floating, "mousemove", (event) => {
      const item = itemOf(event.target);
      if (!item) return;
      forceSyncFocus = true;
      forceScrollIntoView = false;
      if (focusItemOnHover) syncCurrentTarget(event, item);
    });
    on(floating, "pointerout", (event) => {
      const item = itemOf(event.target);
      if (!item || item.contains(event.relatedTarget)) return;
      if (!isOpen() || !isPointerModality || event.pointerType === "touch") return;
      forceSyncFocus = true;
      if (!focusItemOnHover || list().includes(event.relatedTarget) || !resetOnPointerLeave) return;
      cancelQueuedFocus?.();
      cancelQueuedFocus = null;
      indexRef = -1;
      onNavigate(event);
      if (!virtual && t().contains(floating, t().activeElement(floating.ownerDocument))) {
        floating.focus({ preventScroll: true });
      }
    });

    // The trigger's props.
    function openOnNavigationKeyDown(event) {
      onOpenChange(true, "list-navigation", event);
    }
    on(reference, "keydown", (event) => {
      const currentOpen = isOpen();
      isPointerModality = false;
      const isArrowKey = event.key.startsWith("Arrow");
      const isParentCrossOpenKey = isCrossOrientationOpenKey(event.key, parentOrientation, rtl);
      const isMainKey = isMainOrientationKey(event.key, orientation);
      const isNavigationKey = (nested ? isParentCrossOpenKey : isMainKey) || event.key === "Enter" || event.key.trim() === "";
      if (virtual && currentOpen) {
        commonOnKeyDown(event);
        return;
      }
      if (!currentOpen && !openOnArrowKeyDown && isArrowKey) return;
      if (isNavigationKey) {
        const isParentMainKey = isMainOrientationKey(event.key, parentOrientation);
        key = nested && isParentMainKey ? null : event.key;
      }
      if (nested) {
        if (isParentCrossOpenKey) {
          stopEvent(event);
          if (currentOpen) {
            indexRef = getMinListIndex(list(), disabledIndices);
            onNavigate(event);
          } else {
            openOnNavigationKeyDown(event);
          }
        }
        return;
      }
      if (isMainKey) {
        if (selectedIndex() != null) indexRef = selectedIndex();
        stopEvent(event);
        if (!currentOpen && openOnArrowKeyDown) openOnNavigationKeyDown(event);
        else commonOnKeyDown(event);
        if (currentOpen) onNavigate(event);
      }
    });
    on(reference, "focus", (event) => {
      if (isOpen() && !virtual) {
        indexRef = -1;
        onNavigate(event);
      }
    });
    const checkVirtualPointer = (event) => {
      // pointerdown fires first: reset, then check.
      focusItemOnOpenState = focusItemOnOpen;
      if (focusItemOnOpen === "auto" && isVirtualPointerEvent(event)) focusItemOnOpenState = true;
    };
    const checkVirtualMouse = (event) => {
      if (focusItemOnOpen === "auto" && isVirtualClick(event)) focusItemOnOpenState = !virtual;
    };
    on(reference, "pointerdown", checkVirtualPointer);
    on(reference, "pointerenter", checkVirtualPointer);
    on(reference, "mousedown", checkVirtualMouse);
    on(reference, "click", checkVirtualMouse);

    return {
      open,
      close,
      sync,
      cleanup() {
        cancelAnimationFrame(focusFrame);
        cleanups.splice(0).forEach((cleanup) => cleanup());
      },
    };
  }

  window.templ = window.templ || {};
  window.templ.listNavigation = { useListNavigation };
})();

// components/baseui/use_transition_status.js
// Port of @base-ui/react internals/useTransitionStatus.ts with
// useOpenChangeComplete.ts and useAnimationsFinished.ts (1.6.0).
//
// The popup and its backdrop render the status: data-open or data-closed,
// plus data-starting-style for the first frame of an open and
// data-ending-style while it closes. The positioner and the arrow render only
// data-open or data-closed (popupStateMapping), and the positioner has its
// transitions off while starting (getDisabledMountTransitionStyles) and no
// pointer events while closed (usePositioner's inert). The close
// completes once every animation on the animated element finished, which is
// when Base UI unmounts. Opening again before that cancels the pending close.
//
// status is an array of the parts that render the status, or
// { parts, positioner, stateParts, styleParts }. parts[0] carries the pending
// status; styleParts render only the starting and ending style (the
// collapsible trigger's mapping).
(function () {
  "use strict";

  function set(parts, name, present) {
    parts.forEach((part) => part?.toggleAttribute(name, present));
  }

  function resolve(status) {
    const { parts, positioner = null, stateParts = [], styleParts = [] } = Array.isArray(status) ? { parts: status } : status;
    const own = parts.filter(Boolean);
    return {
      parts: [...own, ...styleParts.filter(Boolean)],
      open: [...own, positioner, ...stateParts].filter(Boolean),
      positioner,
    };
  }

  // usePositioner's inert: a closed positioner takes no pointer events, also
  // during its exit animation. Opening only takes back that none, so a value
  // safePolygon set stays, as React leaves a style it did not render.
  function setOpen(status, isOpen) {
    set(status.open, "data-open", isOpen);
    set(status.open, "data-closed", !isOpen);
    const style = status.positioner?.style;
    if (!style) return;
    if (!isOpen) style.pointerEvents = "none";
    else if (style.pointerEvents === "none") style.pointerEvents = "";
  }

  // useAnimationsFinished: runs fn once every animation on the element
  // finished, as long as isCurrent() still holds. An animation aborted
  // because a property it depends on changed may be followed by a new one,
  // so check again before running fn.
  function whenAnimationsFinish(animated, isCurrent, fn) {
    const exec = () => {
      if (!isCurrent()) return;
      if (typeof animated?.getAnimations !== "function") return fn();
      Promise.all(animated.getAnimations().map((animation) => animation.finished)).then(() => {
        if (isCurrent()) fn();
      }, () => {
        const running = animated.getAnimations().some((a) => a.pending || a.playState !== "finished");
        if (running) exec();
        else if (isCurrent()) fn();
      });
    };
    // One frame, so the new style's animations are registered.
    requestAnimationFrame(exec);
  }

  // onComplete, when given, runs once the open animations on animated
  // finished (useOpenChangeComplete with open true).
  function open(statusParam, animated, onComplete) {
    const status = resolve(statusParam);
    const { parts, positioner } = status;
    const main = parts[0];
    const token = {};
    main._templTransition = token;
    set(parts, "data-ending-style", false);
    setOpen(status, true);
    set(parts, "data-starting-style", true);
    if (positioner) positioner.style.transition = "none";
    // Compute the starting style once, so transitions start from it.
    void main.offsetWidth;
    requestAnimationFrame(() => {
      if (main._templTransition !== token) return;
      set(parts, "data-starting-style", false);
      if (positioner) positioner.style.transition = "";
      if (onComplete) whenAnimationsFinish(animated, () => main._templTransition === token, onComplete);
    });
  }

  // deferEnding sets data-ending-style one frame after data-closed, Base UI's
  // deferEndingState, and calls onEnding then. onEnding returning false
  // completes the close at once.
  function close(statusParam, animated, onComplete, { deferEnding = false, onEnding } = {}) {
    const status = resolve(statusParam);
    const { parts, positioner } = status;
    const main = parts[0];
    const token = {};
    main._templTransition = token;
    set(parts, "data-starting-style", false);
    if (positioner) positioner.style.transition = "";
    setOpen(status, false);

    const done = () => {
      if (main._templTransition !== token) return;
      main._templTransition = null;
      set(parts, "data-ending-style", false);
      onComplete?.();
    };
    const ending = () => {
      set(parts, "data-ending-style", true);
      if (onEnding?.() === false) return done();
      whenAnimationsFinish(animated, () => main._templTransition === token, done);
    };
    if (!deferEnding) return ending();
    requestAnimationFrame(() => {
      if (main._templTransition === token) ending();
    });
  }

  // Sets the state without a transition, like an unmount without exit
  // animation, and cancels one in flight.
  function reset(statusParam, isOpen) {
    const status = resolve(statusParam);
    status.parts[0]._templTransition = null;
    set(status.parts, "data-starting-style", false);
    set(status.parts, "data-ending-style", false);
    if (status.positioner) status.positioner.style.transition = "";
    setOpen(status, isOpen);
  }

  // Whether a close is in flight, Base UI's transitionStatus === "ending".
  function isEnding(element) {
    return !!element?.hasAttribute("data-ending-style");
  }

  // useAnimationsFinished on its own, for parts whose status another store
  // drives, like the toast manager.
  function animationsFinished(element, fn) {
    whenAnimationsFinish(element, () => element.isConnected, fn);
  }

  window.templ = window.templ || {};
  window.templ.transition = { open, close, reset, isEnding, animationsFinished };
})();

// components/baseui/use_trigger_focus_guards.js
// Port of @base-ui/react utils/popups/useTriggerFocusGuards.ts (1.6.0) with the
// guards PopoverTrigger and MenuTrigger render around their trigger while
// their non modal popup is mounted.
//
//   const guards = window.templ.triggerFocusGuards.attach(trigger, options)
//   guards.focusTarget   the guard after the trigger, the focus manager's
//                        nextFocusableElement
//   guards.remove()      once the popup unmounted
//
//   positioner                 the popup's positioner
//   beforeContentFocusGuard()  the focus manager's guard before the content
//   onClose(event)             closes the popup (reason focus-out)
//
// Tabbing out of the trigger backwards closes the popup and moves on; tabbing
// forward enters the popup through its content guard, and leaving the popup
// forward closes it and moves past it.
(function () {
  "use strict";

  const t = () => window.templ.tabbable;

  function attach(trigger, { positioner, beforeContentFocusGuard, onClose }) {
    const { createFocusGuard } = window.templ.focusManager;
    const preFocusGuard = createFocusGuard(null, (event) => {
      onClose(event);
      t().getTabbableBeforeElement(preFocusGuard)?.focus();
    });
    const focusTarget = createFocusGuard(null, (event) => {
      if (positioner && t().isOutsideEvent(event, positioner)) {
        beforeContentFocusGuard()?.focus();
        return;
      }
      onClose(event);
      let nextTabbable = t().getTabbableAfterElement(focusTarget || trigger);
      while (nextTabbable !== null && t().contains(positioner, nextTabbable)) {
        const prevTabbable = nextTabbable;
        nextTabbable = t().getNextTabbable(nextTabbable);
        if (nextTabbable === prevTabbable) break;
      }
      nextTabbable?.focus();
    });
    trigger.before(preFocusGuard);
    trigger.after(focusTarget);
    return {
      focusTarget,
      remove() {
        preFocusGuard.remove();
        focusTarget.remove();
      },
    };
  }

  window.templ = window.templ || {};
  window.templ.triggerFocusGuards = { attach };
})();

// components/baseui/use_typeahead.js
// Port of @base-ui/react floating-ui-react/hooks/useTypeahead.ts (1.6.0).
// Typing a character moves to the next item whose label starts with what was
// typed, until the typing pauses for resetMs.
//
//   const typeahead = window.templ.typeahead.useTypeahead(options)
//   typeahead.reset()     when the popup opens or closes, the source's effect
//   typeahead.cleanup()
//
//   elements        the reference and the floating element, which listen
//   labels()        the items' labels, in list order (listRef)
//   items()         the items, for the visibility check (elementsRef)
//   activeIndex()   selectedIndex()   isOpen()
//   onMatch(index)  onTyping(typing)
//   disabledIndices an array, a function, or undefined
//   resetMs         default 750, Base UI's menus and selects pass 500
(function () {
  "use strict";

  const t = () => window.templ.tabbable;

  function useTypeahead(options) {
    const {
      elements,
      labels,
      items = () => [],
      activeIndex = () => null,
      selectedIndex = () => null,
      isOpen,
      onMatch,
      onTyping,
      disabledIndices,
      resetMs = 750,
    } = options;
    let string = "";
    let prevIndex = selectedIndex() ?? activeIndex() ?? -1;
    let matchIndex = null;
    let timer = 0;
    const cleanups = [];
    const stopEvent = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };

    function isItemAvailable(index) {
      const element = items()[index];
      if (element && !t().isElementVisible(element)) return false;
      return disabledIndices == null || !window.templ.composite.isListIndexDisabled([], index, disabledIndices);
    }

    function getMatchingIndex(list, value, startIndex = 0) {
      if (list.length === 0) return -1;
      const normalizedStartIndex = ((startIndex % list.length) + list.length) % list.length;
      const lowerString = value.toLowerCase();
      for (let offset = 0; offset < list.length; offset += 1) {
        const index = (normalizedStartIndex + offset) % list.length;
        const text = list[index];
        if (!text?.toLowerCase().startsWith(lowerString) || !isItemAvailable(index)) continue;
        return index;
      }
      return -1;
    }

    function onKeyDown(event) {
      const listContent = labels();
      // Space continues a typeahead session in progress.
      if (string.length > 0 && event.key === " ") {
        stopEvent(event);
        onTyping?.(true);
      }
      if (string.length > 0 && string[0] !== " ") {
        if (getMatchingIndex(listContent, string) === -1 && event.key !== " ") onTyping?.(false);
      }
      if (listContent == null || event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isOpen() && event.key !== " ") {
        stopEvent(event);
        onTyping?.(true);
      }
      const isNewSession = string === "";
      if (isNewSession) prevIndex = selectedIndex() ?? activeIndex() ?? -1;
      // Rapid presses of one letter cycle through the items starting with it,
      // unless a label repeats its first letter, like "llama".
      const allowRapidSuccessionOfFirstLetter = listContent.every((text, index) =>
        text && isItemAvailable(index) ? text[0]?.toLowerCase() !== text[1]?.toLowerCase() : true);
      if (allowRapidSuccessionOfFirstLetter && string === event.key) {
        string = "";
        prevIndex = matchIndex;
      }
      string += event.key;
      clearTimeout(timer);
      timer = setTimeout(() => {
        string = "";
        prevIndex = matchIndex;
        onTyping?.(false);
      }, resetMs);
      const start = (isNewSession ? selectedIndex() ?? activeIndex() ?? -1 : prevIndex) ?? 0;
      const index = getMatchingIndex(listContent, string, start + 1);
      if (index !== -1) {
        onMatch?.(index);
        matchIndex = index;
      } else if (event.key !== " ") {
        string = "";
        onTyping?.(false);
      }
    }

    // Leaving the reference and the popup ends the session.
    function onBlur(event) {
      const next = event.relatedTarget;
      if (elements.some((element) => t().contains(element, next))) return;
      clearTimeout(timer);
      string = "";
      prevIndex = matchIndex;
      onTyping?.(false);
    }

    elements.filter(Boolean).forEach((element) => {
      element.addEventListener("keydown", onKeyDown);
      element.addEventListener("focusout", onBlur);
      cleanups.push(() => {
        element.removeEventListener("keydown", onKeyDown);
        element.removeEventListener("focusout", onBlur);
      });
    });

    return {
      // The source's effects on open and selectedIndex.
      reset() {
        clearTimeout(timer);
        matchIndex = null;
        string = "";
        prevIndex = selectedIndex() ?? activeIndex() ?? -1;
      },
      cleanup() {
        clearTimeout(timer);
        cleanups.splice(0).forEach((cleanup) => cleanup());
      },
    };
  }

  window.templ = window.templ || {};
  window.templ.typeahead = { useTypeahead };
})();

// components/avatar/avatar.js
(function () {
  "use strict";

  // Port of Base UI's AvatarImage and AvatarFallback: the image mounts once
  // it loaded, the fallback unmounts then. Until it loads, or when it never
  // does, the fallback shows. Mounting is [hidden] here, the browser still
  // loads a hidden image.
  function loaded(img) {
    img.hidden = false;
    img.parentElement
      ?.querySelectorAll(':scope > [data-slot="avatar-fallback"]')
      .forEach((fallback) => (fallback.hidden = true));
  }

  // Images that load after this script runs.
  document.addEventListener(
    "load",
    (e) => {
      const img = e.target;
      if (img.matches && img.matches('[data-slot="avatar-image"]')) loaded(img);
    },
    true,
  );

  // Images that already loaded before this script ran.
  window.templ.lifecycle.register('[data-slot="avatar-image"]', {
    init(img) {
      if (img.complete && img.naturalWidth > 0) loaded(img);
    },
  });
})();

// components/calendar/calendar.js
// Port of react-day-picker 9.8.1's DayPicker with shadcn's Calendar
// (classNames, Root, Chevron, CalendarDayButton, WeekNumber). The root
// carries the props, the template the parts with shadcn's style classes; each
// render builds the tree like React and patches the DOM in place.
(function () {
  "use strict";

  const ROOT = '[data-slot="calendar"]';

  // ----- DateLib: the date-fns functions DayPicker uses, local time -------

  const MS_WEEK = 7 * 24 * 60 * 60 * 1000;

  function newDate(y, m, d) {
    return new Date(y, m, d);
  }
  // The functions of a day, the same in every calendar system.
  const startOfDay = (d) => newDate(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => newDate(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const addWeeks = (d, n) => addDays(d, n * 7);
  const isSameDay = (a, b) => +startOfDay(a) === +startOfDay(b);
  const isBefore = (a, b) => +a < +b;
  const isAfter = (a, b) => +a > +b;
  const differenceInCalendarDays = (a, b) => Math.round((+startOfDay(a) - +startOfDay(b)) / 864e5);
  const isDate = (v) => v instanceof Date;
  const max = (dates) => new Date(Math.max(...dates.map(Number)));
  const min = (dates) => new Date(Math.min(...dates.map(Number)));

  // A calendar system: the year, month (0-11) and day of a Date, and the Date
  // of a year, month and day, out of range values rolling over like Date's.
  // date-fns works on the Gregorian one, date-fns-jalali on the Jalali one.
  const GREGORIAN = {
    getFullYear: (d) => d.getFullYear(),
    getMonth: (d) => d.getMonth(),
    getDate: (d) => d.getDate(),
    newDate,
  };

  // date-fns-jalali's _lib/jalali.js: Jalali and Gregorian dates through the
  // Julian Day number.
  const PERSIAN_EPOCH = 1948320;
  const PERSIAN_NUM_DAYS = [0, 31, 62, 93, 124, 155, 186, 216, 246, 276, 306, 336];
  const div = (a, b) => ~~(a / b);
  const mod = (a, b) => a - ~~(a / b) * b;
  const pmod = (a, b) => mod(mod(a, b) + b, b);
  function normalizeMonth(year, month) {
    month = month - 1;
    if (month < 0) {
      const oldMonth = month;
      month = pmod(month, 12);
      year -= div(month - oldMonth, 12);
    }
    if (month > 11) {
      year += div(month, 12);
      month = mod(month, 12);
    }
    return [year, month + 1];
  }
  function j2d(jy, jm, jd) {
    [jy, jm] = normalizeMonth(jy, jm);
    let julianDay = PERSIAN_EPOCH - 1 + 365 * (jy - 1) + div(8 * jy + 21, 33);
    if (jm !== 1) julianDay += PERSIAN_NUM_DAYS[jm - 1];
    return julianDay + jd;
  }
  function d2j(julianDay) {
    const daysSinceEpoch = julianDay - PERSIAN_EPOCH;
    let year = 1 + div(33 * daysSinceEpoch + 3, 12053);
    let dayOfYear = daysSinceEpoch - (365 * (year - 1) + div(8 * year + 21, 33));
    if (dayOfYear < 0) {
      year--;
      dayOfYear = daysSinceEpoch - (365 * (year - 1) + div(8 * year + 21, 33));
    }
    const month = dayOfYear < 216 ? div(dayOfYear, 31) : div(dayOfYear - 6, 30);
    return { jy: year, jm: month + 1, jd: dayOfYear - PERSIAN_NUM_DAYS[month] + 1 };
  }
  function g2d(gy, gm, gd) {
    [gy, gm] = normalizeMonth(gy, gm);
    return (
      div(1461 * (gy + 4800 + div(gm - 14, 12)), 4) +
      div(367 * (gm - 2 - 12 * div(gm - 14, 12)), 12) -
      div(3 * div(gy + 4900 + div(gm - 14, 12), 100), 4) +
      gd -
      32075
    );
  }
  function d2g(jdn) {
    let L = jdn + 68569;
    const n = div(4 * L, 146097);
    L = L - div(146097 * n + 3, 4);
    const i = div(4000 * (L + 1), 1461001);
    L = L - div(1461 * i, 4) + 31;
    const j = div(80 * L, 2447);
    const gd = L - div(2447 * j, 80);
    L = div(j, 11);
    return { gy: 100 * (n - 49) + i + L, gm: j + 2 - 12 * L, gd };
  }
  const jalaliOf = (d) => d2j(g2d(d.getFullYear(), d.getMonth() + 1, d.getDate()));
  // date-fns-jalali's _core: getFullYear, getMonth, getDate and newDate.
  const JALALI = {
    getFullYear: (d) => jalaliOf(d).jy,
    getMonth: (d) => jalaliOf(d).jm - 1,
    getDate: (d) => jalaliOf(d).jd,
    newDate(y, m, d) {
      const g = d2g(j2d(y, m + 1, d));
      return newDate(g.gy, g.gm - 1, g.gd);
    },
  };

  // The functions of months and years in a calendar system.
  function calendarFns(c) {
    const startOfMonth = (d) => c.newDate(c.getFullYear(d), c.getMonth(d), 1);
    const endOfMonth = (d) => c.newDate(c.getFullYear(d), c.getMonth(d) + 1, 0);
    function addMonths(d, n) {
      const target = c.newDate(c.getFullYear(d), c.getMonth(d) + n, 1);
      const days = c.getDate(endOfMonth(target));
      return c.newDate(c.getFullYear(target), c.getMonth(target), Math.min(c.getDate(d), days));
    }
    return {
      newDate: c.newDate,
      getYear: c.getFullYear,
      getMonth: c.getMonth,
      getDate: c.getDate,
      startOfMonth,
      endOfMonth,
      startOfYear: (d) => c.newDate(c.getFullYear(d), 0, 1),
      endOfYear: (d) => c.newDate(c.getFullYear(d) + 1, 0, 0),
      addMonths,
      addYears: (d, n) => addMonths(d, n * 12),
      setMonth: (d, m) => addMonths(d, m - c.getMonth(d)),
      setYear: (d, y) => addMonths(d, (y - c.getFullYear(d)) * 12),
      isSameMonth: (a, b) => c.getFullYear(a) === c.getFullYear(b) && c.getMonth(a) === c.getMonth(b),
      isSameYear: (a, b) => c.getFullYear(a) === c.getFullYear(b),
      differenceInCalendarMonths: (a, b) => (c.getFullYear(a) - c.getFullYear(b)) * 12 + (c.getMonth(a) - c.getMonth(b)),
    };
  }

  // options.dateLib "persian" is react-day-picker/persian's getDateLib, the
  // date-fns-jalali functions; its format falls back to date-fns-jalali's
  // faIR whatever the locale. options.numerals replaces the digits of what
  // format returns, like DateLib's numerals.
  function createDateLib(options) {
    const persian = options.dateLib === "persian";
    const c = persian ? JALALI : GREGORIAN;
    const fns = calendarFns(c);
    const weekStartsOn = options.weekStartsOn ?? 0;
    // enUS and faIR: the first week contains the first day of the year.
    const firstWeekContainsDate = 1;
    const startOfWeek = (d) => addDays(startOfDay(d), -((d.getDay() - weekStartsOn + 7) % 7));
    const endOfWeek = (d) => addDays(startOfWeek(d), 6);
    const startOfISOWeek = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
    const endOfISOWeek = (d) => addDays(startOfISOWeek(d), 6);
    function getWeekYear(d) {
      const year = c.getFullYear(d);
      if (+d >= +startOfWeek(c.newDate(year + 1, 0, firstWeekContainsDate))) return year + 1;
      if (+d >= +startOfWeek(c.newDate(year, 0, firstWeekContainsDate))) return year;
      return year - 1;
    }
    const getWeek = (d) =>
      Math.round((+startOfWeek(d) - +startOfWeek(c.newDate(getWeekYear(d), 0, firstWeekContainsDate))) / MS_WEEK) + 1;
    function getISOWeek(d) {
      const thursday = addDays(startOfISOWeek(d), 3);
      const firstThursday = addDays(startOfISOWeek(newDate(thursday.getFullYear(), 0, 4)), 3);
      return Math.round((+thursday - +firstThursday) / MS_WEEK) + 1;
    }
    let digits;
    const formatNumber = (value) => {
      if (!options.numerals || options.numerals === "latn") return String(value);
      if (!digits) {
        const formatter = new Intl.NumberFormat("en-US", { numberingSystem: options.numerals });
        digits = Array.from({ length: 10 }, (_, i) => formatter.format(i));
      }
      return String(value).replace(/\d/g, (d) => digits[d]);
    };
    return {
      options,
      ...fns,
      today: () => startOfDay(new Date()),
      startOfWeek,
      endOfWeek,
      startOfISOWeek,
      endOfISOWeek,
      getWeek,
      getISOWeek,
      formatNumber,
      format: (date, fmt) => formatNumber(format(date, fmt, persian ? FA_IR : options.locale, c)),
    };
  }

  // date-fns enUS for the tokens DayPicker formats with; a ported date-fns
  // locale below, another locale goes through Intl.
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const pad = (n, l = 2) => String(n).padStart(l, "0");
  function ordinal(n) {
    const rem100 = n % 100;
    if (rem100 > 20 || rem100 < 10) {
      if (rem100 % 10 === 1) return n + "st";
      if (rem100 % 10 === 2) return n + "nd";
      if (rem100 % 10 === 3) return n + "rd";
    }
    return n + "th";
  }
  // date-fns locales ported for the tokens DayPicker formats with (the
  // localize month and day values, ordinalNumber and formatLong's full
  // date), used instead of Intl for their code. arSA is
  // react-day-picker/locale's arSA, date-fns locale/ar-SA.
  const DATE_FNS_LOCALES = {
    "ar-SA": {
      months: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
      days: {
        short: ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"],
        wide: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
      },
      ordinalNumber: (n) => String(n),
      // formatLong.date full: "EEEE, MMMM do, y".
      dateFull: (date, l, c) =>
        `${l.days.wide[date.getDay()]}, ${l.months[c.getMonth(date)]} ${l.ordinalNumber(c.getDate(date))}, ${c.getFullYear(date)}`,
      weekStartsOn: 0,
    },
  };
  // date-fns-jalali's faIR (locale/fa-IR), the default locale of its format.
  const FA_IR = {
    months: ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"],
    days: {
      short: ["1ش", "2ش", "3ش", "4ش", "5ش", "ج", "ش"],
      wide: ["یک‌شنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه", "شنبه"],
    },
    ordinalNumber: (n) => n + "-ام",
    // formatLong.date full: "EEEE do MMMM y".
    dateFull: (date, l, c) =>
      `${l.days.wide[date.getDay()]} ${l.ordinalNumber(c.getDate(date))} ${l.months[c.getMonth(date)]} ${c.getFullYear(date)}`,
    weekStartsOn: 6,
  };
  function formatDateFns(date, fmt, l, c) {
    switch (fmt) {
      case "LLLL y":
        return `${l.months[c.getMonth(date)]} ${c.getFullYear(date)}`;
      case "LLLL":
        return l.months[c.getMonth(date)];
      case "PPPP":
        return l.dateFull(date, l, c);
      case "cccc":
        return l.days.wide[date.getDay()];
      case "cccccc":
        return l.days.short[date.getDay()];
    }
    return date.toString();
  }

  // locale is a code or a ported locale, c the calendar system.
  function format(date, fmt, locale, c = GREGORIAN) {
    switch (fmt) {
      case "yyyy-MM-dd":
        return `${pad(c.getFullYear(date), 4)}-${pad(c.getMonth(date) + 1)}-${pad(c.getDate(date))}`;
      case "yyyy-MM":
        return `${pad(c.getFullYear(date), 4)}-${pad(c.getMonth(date) + 1)}`;
      case "yyyy":
        return pad(c.getFullYear(date), 4);
      case "d":
        return String(c.getDate(date));
    }
    if (locale && typeof locale === "object") return formatDateFns(date, fmt, locale, c);
    if (locale && DATE_FNS_LOCALES[locale]) return formatDateFns(date, fmt, DATE_FNS_LOCALES[locale], c);
    if (locale && !/^en(-US)?$/.test(locale)) {
      const opts = {
        "LLLL y": { month: "long", year: "numeric" },
        LLLL: { month: "long" },
        PPPP: { dateStyle: "full" },
        cccc: { weekday: "long" },
        cccccc: { weekday: "short" },
      }[fmt];
      return new Intl.DateTimeFormat(locale, opts).format(date);
    }
    switch (fmt) {
      case "LLLL y":
        return `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
      case "LLLL":
        return MONTHS[date.getMonth()];
      case "PPPP":
        return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${ordinal(date.getDate())}, ${date.getFullYear()}`;
      case "cccc":
        return WEEKDAYS[date.getDay()];
      case "cccccc":
        return WEEKDAYS[date.getDay()].slice(0, 2);
    }
    return date.toString();
  }

  function parseDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    return m ? newDate(+m[1], +m[2] - 1, +m[3]) : undefined;
  }

  // A matcher from its JSON: a date string, an array of matchers or an
  // object with Date strings.
  function parseMatcher(v) {
    if (typeof v === "string") return parseDate(v);
    if (Array.isArray(v)) return v.map(parseMatcher);
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, x] of Object.entries(v)) out[k] = k === "dayOfWeek" ? x : parseMatcher(x);
      return out;
    }
    return v;
  }

  // ----- utils --------------------------------------------------------------

  const isDateInterval = (m) => Boolean(m && typeof m === "object" && "before" in m && "after" in m);
  const isDateRange = (v) => Boolean(v && typeof v === "object" && "from" in v);
  const isDateAfterType = (v) => Boolean(v && typeof v === "object" && "after" in v);
  const isDateBeforeType = (v) => Boolean(v && typeof v === "object" && "before" in v);
  const isDayOfWeekType = (v) => Boolean(v && typeof v === "object" && "dayOfWeek" in v);
  const isDatesArray = (v) => Array.isArray(v) && v.every(isDate);

  function rangeIncludesDate(range, date, excludeEnds = false) {
    let { from, to } = range;
    if (from && to) {
      if (differenceInCalendarDays(to, from) < 0) [from, to] = [to, from];
      return (
        differenceInCalendarDays(date, from) >= (excludeEnds ? 1 : 0) &&
        differenceInCalendarDays(to, date) >= (excludeEnds ? 1 : 0)
      );
    }
    if (!excludeEnds && to) return isSameDay(to, date);
    if (!excludeEnds && from) return isSameDay(from, date);
    return false;
  }

  function dateMatchModifiers(date, matchers) {
    const matchersArr = !Array.isArray(matchers) ? [matchers] : matchers;
    return matchersArr.some((matcher) => {
      if (typeof matcher === "boolean") return matcher;
      if (isDate(matcher)) return isSameDay(date, matcher);
      if (isDatesArray(matcher)) return matcher.includes(date);
      if (isDateRange(matcher)) return rangeIncludesDate(matcher, date, false);
      if (isDayOfWeekType(matcher)) {
        if (!Array.isArray(matcher.dayOfWeek)) return matcher.dayOfWeek === date.getDay();
        return matcher.dayOfWeek.includes(date.getDay());
      }
      if (isDateInterval(matcher)) {
        const diffBefore = differenceInCalendarDays(matcher.before, date);
        const diffAfter = differenceInCalendarDays(matcher.after, date);
        const isDayBefore = diffBefore > 0;
        const isDayAfter = diffAfter < 0;
        if (isAfter(matcher.before, matcher.after)) return isDayAfter && isDayBefore;
        return isDayBefore || isDayAfter;
      }
      if (isDateAfterType(matcher)) return differenceInCalendarDays(date, matcher.after) > 0;
      if (isDateBeforeType(matcher)) return differenceInCalendarDays(matcher.before, date) > 0;
      if (typeof matcher === "function") return matcher(date);
      return false;
    });
  }

  function addToRange(date, initialRange, minDays = 0, maxDays = 0, required = false) {
    const { from, to } = initialRange || {};
    let range;
    if (!from && !to) {
      range = { from: date, to: minDays > 0 ? undefined : date };
    } else if (from && !to) {
      if (isSameDay(from, date)) range = required ? { from, to: undefined } : undefined;
      else if (isBefore(date, from)) range = { from: date, to: from };
      else range = { from, to: date };
    } else if (from && to) {
      if (isSameDay(from, date) && isSameDay(to, date)) range = required ? { from, to } : undefined;
      else if (isSameDay(from, date)) range = { from, to: minDays > 0 ? undefined : date };
      else if (isSameDay(to, date)) range = { from: date, to: minDays > 0 ? undefined : date };
      else if (isBefore(date, from)) range = { from: date, to };
      else if (isAfter(date, from)) range = { from, to: date };
      else if (isAfter(date, to)) range = { from, to: date };
      else throw new Error("Invalid range");
    }
    if (range?.from && range?.to) {
      const diff = differenceInCalendarDays(range.to, range.from);
      if (maxDays > 0 && diff > maxDays) range = { from: date, to: undefined };
      else if (minDays > 1 && diff < minDays) range = { from: date, to: undefined };
    }
    return range;
  }

  // ----- the calendar model -------------------------------------------------

  class CalendarDay {
    constructor(date, displayMonth, dateLib) {
      this.date = date;
      this.displayMonth = displayMonth;
      this.dateLib = dateLib;
      this.outside = Boolean(displayMonth && !dateLib.isSameMonth(date, displayMonth));
    }
    isEqualTo(day) {
      return isSameDay(day.date, this.date) && this.dateLib.isSameMonth(day.displayMonth, this.displayMonth);
    }
  }

  function getNavMonths(props, dateLib) {
    let { startMonth, endMonth } = props;
    const { startOfYear, startOfMonth, endOfMonth, addYears, endOfYear } = dateLib;
    const hasYearDropdown = props.captionLayout === "dropdown" || props.captionLayout === "dropdown-years";
    if (startMonth) startMonth = startOfMonth(startMonth);
    else if (hasYearDropdown) startMonth = startOfYear(addYears(dateLib.today(), -100));
    if (endMonth) endMonth = endOfMonth(endMonth);
    else if (hasYearDropdown) endMonth = endOfYear(dateLib.today());
    return [startMonth ? startOfDay(startMonth) : startMonth, endMonth ? startOfDay(endMonth) : endMonth];
  }

  function getInitialMonth(props, navStart, navEnd, dateLib) {
    const { month, defaultMonth, numberOfMonths = 1 } = props;
    const { differenceInCalendarMonths, addMonths, startOfMonth } = dateLib;
    let initialMonth = month || defaultMonth || dateLib.today();
    if (navEnd && differenceInCalendarMonths(navEnd, initialMonth) < numberOfMonths - 1) {
      initialMonth = addMonths(navEnd, -1 * (numberOfMonths - 1));
    }
    if (navStart && differenceInCalendarMonths(initialMonth, navStart) < 0) initialMonth = navStart;
    return startOfMonth(initialMonth);
  }

  // useCalendar: the displayed months with their weeks and days.
  function getCalendar(props, firstMonth, navStart, navEnd, dateLib) {
    const { numberOfMonths = 1, fixedWeeks, ISOWeek } = props;
    const { addMonths, endOfMonth, differenceInCalendarMonths, startOfMonth } = dateLib;
    const displayMonths = [];
    for (let i = 0; i < numberOfMonths; i++) {
      const month = addMonths(firstMonth, i);
      if (navEnd && month > navEnd) break;
      displayMonths.push(month);
    }
    const sow = (d) => (ISOWeek ? dateLib.startOfISOWeek(d) : dateLib.startOfWeek(d));
    const eow = (d) => (ISOWeek ? dateLib.endOfISOWeek(d) : dateLib.endOfWeek(d));
    // getDates
    const maxDate = props.endMonth ? endOfMonth(props.endMonth) : undefined;
    const firstMonthOf = displayMonths[0];
    const lastMonth = displayMonths[displayMonths.length - 1];
    const startWeekFirstDate = sow(firstMonthOf);
    const endWeekLastDate = eow(endOfMonth(lastMonth));
    const nOfDays = differenceInCalendarDays(endWeekLastDate, startWeekFirstDate);
    const nOfMonths = differenceInCalendarMonths(lastMonth, firstMonthOf) + 1;
    const dates = [];
    for (let i = 0; i <= nOfDays; i++) {
      const date = addDays(startWeekFirstDate, i);
      if (maxDate && isAfter(date, maxDate)) break;
      dates.push(date);
    }
    const extraDates = 42 * nOfMonths;
    if (fixedWeeks && dates.length < extraDates) {
      const daysToAdd = extraDates - dates.length;
      for (let i = 0; i < daysToAdd; i++) dates.push(addDays(dates[dates.length - 1], 1));
    }
    // getMonths
    const months = displayMonths.map((month) => {
      const firstDateOfFirstWeek = sow(month);
      const lastDateOfLastWeek = eow(endOfMonth(month));
      const monthDates = dates.filter((date) => date >= firstDateOfFirstWeek && date <= lastDateOfLastWeek);
      if (fixedWeeks && monthDates.length < 42) {
        const daysToAdd = 42 - monthDates.length;
        monthDates.push(...dates.filter((date) => date > lastDateOfLastWeek && date <= addDays(lastDateOfLastWeek, daysToAdd)));
      }
      const weeks = [];
      for (const date of monthDates) {
        const weekNumber = ISOWeek ? dateLib.getISOWeek(date) : dateLib.getWeek(date);
        const day = new CalendarDay(date, month, dateLib);
        const week = weeks.find((w) => w.weekNumber === weekNumber);
        if (!week) weeks.push({ weekNumber, days: [day] });
        else week.days.push(day);
      }
      return { date: month, weeks };
    });
    const days = months.flatMap((m) => m.weeks.flatMap((w) => w.days));
    // getPreviousMonth and getNextMonth
    const month = startOfMonth(firstMonth);
    let previousMonth = addMonths(month, -1);
    if (navStart && differenceInCalendarMonths(month, navStart) <= 0) previousMonth = undefined;
    let nextMonth = addMonths(month, 1);
    if (navEnd && differenceInCalendarMonths(navEnd, firstMonth) < numberOfMonths) nextMonth = undefined;
    return { months, days, previousMonth, nextMonth };
  }

  // createGetModifiers
  function createGetModifiers(days, props, navStart, navEnd, dateLib) {
    const { disabled, hidden, modifiers, showOutsideDays } = props;
    const { startOfMonth, endOfMonth, isSameMonth } = dateLib;
    const computedNavStart = navStart && startOfMonth(navStart);
    const computedNavEnd = navEnd && endOfMonth(navEnd);
    const internal = { focused: [], outside: [], disabled: [], hidden: [], today: [] };
    const custom = {};
    for (const day of days) {
      const { date, displayMonth } = day;
      const isOutside = Boolean(displayMonth && !isSameMonth(date, displayMonth));
      const isBeforeNavStart = Boolean(computedNavStart && isBefore(date, computedNavStart));
      const isAfterNavEnd = Boolean(computedNavEnd && isAfter(date, computedNavEnd));
      const isDisabled = Boolean(disabled && dateMatchModifiers(date, disabled));
      const isHidden =
        Boolean(hidden && dateMatchModifiers(date, hidden)) || isBeforeNavStart || isAfterNavEnd || (!showOutsideDays && isOutside);
      if (isOutside) internal.outside.push(day);
      if (isDisabled) internal.disabled.push(day);
      if (isHidden) internal.hidden.push(day);
      if (isSameDay(date, dateLib.today())) internal.today.push(day);
      if (modifiers) {
        Object.keys(modifiers).forEach((name) => {
          const value = modifiers[name];
          if (!(value ? dateMatchModifiers(date, value) : false)) return;
          (custom[name] ||= []).push(day);
        });
      }
    }
    return (day) => {
      const dayFlags = { focused: false, disabled: false, hidden: false, outside: false, today: false };
      const customModifiers = {};
      for (const name in internal) dayFlags[name] = internal[name].some((d) => d === day);
      for (const name in custom) customModifiers[name] = custom[name].some((d) => d === day);
      return { ...dayFlags, ...customModifiers };
    };
  }

  // calculateFocusTarget
  function calculateFocusTarget(days, getModifiers, isSelected, lastFocused) {
    const focusable = (m) => !m.disabled && !m.hidden && !m.outside;
    let focusTarget;
    let priority = -1;
    for (const day of days) {
      const m = getModifiers(day);
      if (!focusable(m)) continue;
      if (m.focused && priority < 3) {
        focusTarget = day;
        priority = 3;
      } else if (lastFocused?.isEqualTo(day) && priority < 2) {
        focusTarget = day;
        priority = 2;
      } else if (isSelected(day.date) && priority < 1) {
        focusTarget = day;
        priority = 1;
      } else if (m.today && priority < 0) {
        focusTarget = day;
        priority = 0;
      }
    }
    return focusTarget || days.find((day) => focusable(getModifiers(day)));
  }

  // getNextFocus with getFocusableDate
  function getNextFocus(moveBy, moveDir, refDay, navStart, navEnd, props, dateLib, attempt = 0) {
    if (attempt > 365) return undefined;
    const moveFns = {
      day: addDays,
      week: addWeeks,
      month: dateLib.addMonths,
      year: dateLib.addYears,
      startOfWeek: (d) => (props.ISOWeek ? dateLib.startOfISOWeek(d) : dateLib.startOfWeek(d)),
      endOfWeek: (d) => (props.ISOWeek ? dateLib.endOfISOWeek(d) : dateLib.endOfWeek(d)),
    };
    let date = moveFns[moveBy](refDay.date, moveDir === "after" ? 1 : -1);
    if (moveDir === "before" && navStart) date = max([navStart, date]);
    else if (moveDir === "after" && navEnd) date = min([navEnd, date]);
    const isDisabled = Boolean(props.disabled && dateMatchModifiers(date, props.disabled));
    const isHidden = Boolean(props.hidden && dateMatchModifiers(date, props.hidden));
    const focusDay = new CalendarDay(date, date, dateLib);
    if (!isDisabled && !isHidden) return focusDay;
    return getNextFocus(moveBy, moveDir, focusDay, navStart, navEnd, props, dateLib, attempt + 1);
  }

  // ----- props and state ------------------------------------------------------

  function json(root, name) {
    const v = root.getAttribute(name);
    return v ? JSON.parse(v) : undefined;
  }

  // weekStartsOn: the prop, else the locale's first day like a date-fns
  // locale's options carry it, else Sunday (enUS).
  function weekStartsOn(root) {
    const prop = root.getAttribute("data-templ-week-starts-on");
    if (prop) return parseInt(prop, 10);
    // react-day-picker/persian's date-fns-jalali falls back to faIR's.
    if (root.getAttribute("data-templ-date-lib") === "persian") return FA_IR.weekStartsOn;
    const locale = root.getAttribute("data-templ-locale");
    if (!locale) return 0;
    if (DATE_FNS_LOCALES[locale]) return DATE_FNS_LOCALES[locale].weekStartsOn;
    try {
      const l = new Intl.Locale(locale);
      const info = l.getWeekInfo?.() ?? l.weekInfo;
      return info ? info.firstDay % 7 : 0;
    } catch {
      return 0;
    }
  }

  function readProps(root) {
    const numberOfMonths = parseInt(root.getAttribute("data-templ-number-of-months"), 10) || 1;
    const props = {
      mode: root.getAttribute("data-mode") || undefined,
      captionLayout: root.getAttribute("data-templ-caption-layout") || "label",
      numberOfMonths,
      showOutsideDays: root.getAttribute("data-templ-show-outside-days") !== "false",
      fixedWeeks: root.hasAttribute("data-templ-fixed-weeks"),
      showWeekNumber: root.hasAttribute("data-week-numbers"),
      ISOWeek: false,
      dir: root.getAttribute("dir") || undefined,
      locale: root.getAttribute("data-templ-locale") || undefined,
      dateLib: root.getAttribute("data-templ-date-lib") || undefined,
      weekStartsOn: weekStartsOn(root),
      month: parseDate(root.getAttribute("data-templ-month")),
      defaultMonth: parseDate(root.getAttribute("data-templ-default-month")),
      startMonth: parseDate(root.getAttribute("data-templ-start-month")),
      endMonth: parseDate(root.getAttribute("data-templ-end-month")),
      disabled: parseMatcher(json(root, "data-templ-disabled")),
      modifiers: parseMatcher(json(root, "data-templ-modifiers")),
      modifiersClassNames: json(root, "data-templ-modifiers-class-names") || {},
      required: root.getAttribute("data-required") === "true",
    };
    const selected = json(root, "data-templ-selected");
    props.selected = selected === undefined ? undefined : parseMatcher(selected);
    return props;
  }

  function stateOf(root) {
    if (!root._templCalendar) {
      const props = readProps(root);
      // react-day-picker/persian's DayPicker defaults numerals to arabext.
      const dateLib = createDateLib({
        locale: props.locale,
        weekStartsOn: props.weekStartsOn,
        dateLib: props.dateLib,
        numerals: props.dateLib === "persian" ? "arabext" : undefined,
      });
      const [navStart, navEnd] = getNavMonths(props, dateLib);
      root._templCalendar = {
        props,
        dateLib,
        navStart,
        navEnd,
        firstMonth: getInitialMonth(props, navStart, navEnd, dateLib),
        selected: props.selected,
        focused: undefined,
        lastFocused: undefined,
        formatters: {},
        components: {},
        // The first render is the server's, unless the calendar sits in a
        // popup that mounts it on open.
        serverRendered: !root.closest("[hidden]"),
      };
    }
    return root._templCalendar;
  }

  // useSelection
  function selection(s) {
    const { mode, required } = s.props;
    const selected = s.selected;
    if (mode === "single") {
      return {
        isSelected: (date) => (selected ? isSameDay(selected, date) : false),
        select: (date) => (!required && selected && isSameDay(date, selected) ? undefined : date),
      };
    }
    if (mode === "multiple") {
      const isSelected = (date) => selected?.some((d) => isSameDay(d, date)) ?? false;
      return {
        isSelected,
        select: (date) => {
          if (isSelected(date)) {
            if (required && selected?.length === 1) return selected;
            return selected?.filter((d) => !isSameDay(d, date));
          }
          return [...(selected ?? []), date];
        },
      };
    }
    if (mode === "range") {
      return {
        isSelected: (date) => selected && rangeIncludesDate(selected, date, false),
        select: (date) => addToRange(date, selected, 0, 0, required),
      };
    }
    return undefined;
  }

  // ----- render ---------------------------------------------------------------

  const CLASS = {
    months: "relative flex flex-col gap-4 md:flex-row rdp-months",
    month: "flex w-full flex-col gap-4 rdp-month",
    monthCaption: "flex h-(--cell-size) w-full items-center justify-center px-(--cell-size) rdp-month_caption",
    dropdowns: "flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium rdp-dropdowns",
    dropdown: "absolute inset-0 bg-popover opacity-0 rdp-dropdown",
    monthGrid: "w-full border-collapse rdp-month_grid",
    weekdays: "flex rdp-weekdays",
    weekday: "flex-1 rounded-(--cell-radius) text-[0.8rem] font-normal text-muted-foreground select-none rdp-weekday",
    weeks: "rdp-weeks",
    week: "mt-2 flex w-full rdp-week",
    weekNumberHeader: "w-(--cell-size) select-none rdp-week_number_header",
    weekNumber: "text-[0.8rem] text-muted-foreground select-none rdp-week_number",
    weekNumberContent: "flex size-(--cell-size) items-center justify-center text-center",
    // classNames per day flag and selection state.
    day: "group/day relative aspect-square h-full w-full rounded-(--cell-radius) p-0 text-center select-none [&:last-child[data-selected=true]_button]:rounded-r-(--cell-radius)",
    focused: "rdp-focused",
    disabled: "text-muted-foreground opacity-50 rdp-disabled",
    hidden: "invisible rdp-hidden",
    outside: "text-muted-foreground aria-selected:text-muted-foreground rdp-outside",
    today: "rounded-(--cell-radius) bg-muted text-foreground data-[selected=true]:rounded-none rdp-today",
    selected: "rdp-selected",
    range_start:
      "relative isolate z-0 rounded-l-(--cell-radius) bg-muted after:absolute after:inset-y-0 after:right-0 after:w-4 after:bg-muted rdp-range_start",
    range_middle: "rounded-none rdp-range_middle",
    range_end:
      "relative isolate z-0 rounded-r-(--cell-radius) bg-muted after:absolute after:inset-y-0 after:left-0 after:w-4 after:bg-muted rdp-range_end",
  };

  const STATUS_STYLE =
    "border: 0px; clip: rect(0px, 0px, 0px, 0px); height: 1px; margin: -1px; overflow: hidden; padding: 0px; position: absolute; width: 1px; white-space: nowrap; overflow-wrap: normal;";

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      node.setAttribute(k, v === true ? "true" : String(v));
    }
    node.append(...children.filter((c) => c !== undefined && c !== null && c !== false));
    return node;
  }

  // The template holds the parts with shadcn's style classes, in order: the
  // nav, the caption label, the dropdown root, the dropdown chevron and the
  // day button.
  function parts(root) {
    const [nav, captionLabel, dropdownRoot, dropdownChevron, dayButton] = root.querySelector(":scope > template").content.children;
    return { nav, captionLabel, dropdownRoot, dropdownChevron, dayButton };
  }

  const clone = (node) => node.cloneNode(true);

  function formatMonthDropdown(s, date) {
    if (s.formatters.formatMonthDropdown) return s.formatters.formatMonthDropdown(date);
    return date.toLocaleString(s.props.locale, { month: "short" });
  }

  function formatWeekdayName(s, weekday) {
    if (s.formatters.formatWeekdayName) return s.formatters.formatWeekdayName(weekday);
    return s.dateLib.format(weekday, "cccccc");
  }

  function dropdown(s, p, { className, ariaLabel, options, value }) {
    const selectedOption = options?.find((o) => o.value === value);
    const select = el(
      "select",
      { class: `${CLASS.dropdown} ${className}`, "aria-label": ariaLabel },
      // The server render marks the selected option, a client render sets
      // the value only.
      (options || []).map((o) =>
        el("option", { value: o.value, disabled: o.disabled ? "" : undefined, selected: s.serverRendered && o.value === value ? "" : undefined }, [o.label]),
      ),
    );
    select.value = String(value);
    const caption = clone(p.captionLabel);
    caption.setAttribute("aria-hidden", "true");
    caption.append(selectedOption ? selectedOption.label : "", clone(p.dropdownChevron));
    const root = clone(p.dropdownRoot);
    root.setAttribute("data-disabled", "false");
    root.append(select, caption);
    return root;
  }

  function build(root) {
    const s = stateOf(root);
    const { props, dateLib } = s;
    const p = parts(root);
    const firstMonth = props.month ? dateLib.startOfMonth(props.month) : s.firstMonth;
    const calendar = getCalendar(props, firstMonth, s.navStart, s.navEnd, dateLib);
    s.calendar = calendar;
    const { months, days, previousMonth, nextMonth } = calendar;
    const getModifiers = createGetModifiers(days, props, s.navStart, s.navEnd, dateLib);
    const sel = selection(s);
    const isSelected = sel?.isSelected ?? (() => false);
    const focusTarget = calculateFocusTarget(days, getModifiers, isSelected, s.lastFocused);
    const isInteractive = props.mode !== undefined;
    const weekStart = props.ISOWeek ? dateLib.startOfISOWeek(dateLib.today()) : dateLib.startOfWeek(dateLib.today());
    const weekdays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    s.dayCells = new Map();

    // Nav
    const nav = clone(p.nav);
    nav.setAttribute("aria-label", "");
    const [prev, next] = nav.children;
    for (const [button, month, label] of [
      [prev, previousMonth, "Go to the Previous Month"],
      [next, nextMonth, "Go to the Next Month"],
    ]) {
      button.setAttribute("aria-label", label);
      if (!month) {
        button.setAttribute("tabindex", "-1");
        button.setAttribute("aria-disabled", "true");
        button.firstElementChild?.setAttribute("disabled", "");
      }
    }

    const monthEls = months.map((calendarMonth, displayIndex) => {
      // MonthCaption
      const caption = el("div", { class: CLASS.monthCaption });
      const captionText = dateLib.format(calendarMonth.date, "LLLL y");
      if (props.captionLayout.startsWith("dropdown")) {
        const nav = el("div", { class: CLASS.dropdowns });
        // getMonthOptions and getYearOptions
        const monthOptions = Array.from({ length: 12 }, (_, m) => {
          const month = dateLib.addMonths(dateLib.startOfYear(calendarMonth.date), m);
          const disabled =
            (s.navStart && month < dateLib.startOfMonth(s.navStart)) || (s.navEnd && month > dateLib.startOfMonth(s.navEnd)) || false;
          return { value: dateLib.getMonth(month), label: formatMonthDropdown(s, month), disabled };
        });
        let yearOptions;
        if (s.navStart && s.navEnd) {
          yearOptions = [];
          const lastNavYear = dateLib.endOfYear(s.navEnd);
          for (let year = dateLib.startOfYear(s.navStart); !isAfter(year, lastNavYear); year = dateLib.addYears(year, 1)) {
            yearOptions.push({ value: dateLib.getYear(year), label: dateLib.format(year, "yyyy"), disabled: false });
          }
        }
        nav.append(
          props.captionLayout === "dropdown" || props.captionLayout === "dropdown-months"
            ? dropdown(s, p, {
                className: "rdp-months_dropdown",
                ariaLabel: "Choose the Month",
                options: monthOptions,
                value: dateLib.getMonth(calendarMonth.date),
              })
            : el("span", {}, [formatMonthDropdown(s, calendarMonth.date)]),
          props.captionLayout === "dropdown" || props.captionLayout === "dropdown-years"
            ? dropdown(s, p, {
                className: "rdp-years_dropdown",
                ariaLabel: "Choose the Year",
                options: yearOptions,
                value: dateLib.getYear(calendarMonth.date),
              })
            : el("span", {}, [dateLib.format(calendarMonth.date, "yyyy")]),
          el("span", { role: "status", "aria-live": "polite", style: STATUS_STYLE }, [captionText]),
        );
        caption.append(nav);
      } else {
        const label = clone(p.captionLabel);
        label.setAttribute("role", "status");
        label.setAttribute("aria-live", "polite");
        label.textContent = captionText;
        caption.append(label);
      }

      // MonthGrid
      const headRow = el("tr", { class: CLASS.weekdays }, [
        props.showWeekNumber && el("th", { "aria-label": "Week Number", class: CLASS.weekNumberHeader, scope: "col" }),
        ...weekdays.map((weekday) =>
          el("th", { "aria-label": dateLib.format(weekday, "cccc"), class: CLASS.weekday, scope: "col" }, [formatWeekdayName(s, weekday)]),
        ),
      ]);
      const tbody = el(
        "tbody",
        { class: CLASS.weeks },
        calendarMonth.weeks.map((week) =>
          el("tr", { class: CLASS.week }, [
            props.showWeekNumber &&
              el("td", { week: "[object Object]", "aria-label": `Week ${week.weekNumber}`, class: CLASS.weekNumber, scope: "row", role: "rowheader" }, [
                el("div", { class: CLASS.weekNumberContent }, [dateLib.formatNumber(week.weekNumber < 10 ? `0${week.weekNumber}` : `${week.weekNumber}`)]),
              ]),
            ...week.days.map((day) => dayCell(s, p, day, getModifiers, isSelected, focusTarget, isInteractive)),
          ]),
        ),
      );
      const table = el(
        "table",
        {
          role: "grid",
          "aria-multiselectable": String(props.mode === "multiple" || props.mode === "range"),
          "aria-label": dateLib.format(calendarMonth.date, "LLLL y") || undefined,
          class: CLASS.monthGrid,
        },
        [el("thead", { "aria-hidden": "true" }, [headRow]), tbody],
      );
      return el("div", { class: CLASS.month }, [caption, table]);
    });

    return [el("div", { class: CLASS.months }, [nav, ...monthEls])];
  }

  function dayCell(s, p, day, getModifiers, isSelected, focusTarget, isInteractive) {
    const { date } = day;
    const { props, dateLib } = s;
    const modifiers = getModifiers(day);
    modifiers.focused = !modifiers.hidden && Boolean(s.focused?.isEqualTo(day));
    modifiers.selected = isSelected(date) || modifiers.selected;
    if (isDateRange(s.selected)) {
      const { from, to } = s.selected;
      modifiers.range_start = Boolean(from && to && isSameDay(date, from));
      modifiers.range_end = Boolean(from && to && isSameDay(date, to));
      modifiers.range_middle = rangeIncludesDate(s.selected, date, true);
    }
    // getClassNamesForModifiers
    const classNames = [CLASS.day];
    if (!props.showWeekNumber) classNames[0] += " [&:first-child[data-selected=true]_button]:rounded-l-(--cell-radius)";
    else classNames[0] += " [&:nth-child(2)[data-selected=true]_button]:rounded-l-(--cell-radius)";
    classNames[0] += " rdp-day";
    for (const [key, active] of Object.entries(modifiers)) {
      if (active !== true) continue;
      if (props.modifiersClassNames[key]) classNames.push(props.modifiersClassNames[key]);
      else if (CLASS[key] && key !== "day") classNames.push(CLASS[key]);
    }
    const label = (base) => {
      let l = dateLib.format(date, "PPPP");
      if (modifiers.today) l = `Today, ${l}`;
      if (base && modifiers.selected) l = `${l}, selected`;
      return l;
    };
    const td = el("td", {
      class: classNames.join(" "),
      role: "gridcell",
      "aria-selected": modifiers.selected || undefined,
      "aria-label": !isInteractive && !modifiers.hidden ? label(false) : undefined,
      "data-day": dateLib.format(date, "yyyy-MM-dd"),
      "data-month": day.outside ? dateLib.format(date, "yyyy-MM") : undefined,
      "data-selected": modifiers.selected || undefined,
      "data-disabled": modifiers.disabled || undefined,
      "data-hidden": modifiers.hidden || undefined,
      "data-outside": day.outside || undefined,
      "data-focused": modifiers.focused || undefined,
      "data-today": modifiers.today || undefined,
    });
    td._templDay = day;
    if (!modifiers.hidden && isInteractive) {
      // CalendarDayButton
      const button = clone(p.dayButton);
      button.setAttribute("tabindex", focusTarget?.isEqualTo(day) ? "0" : "-1");
      if (modifiers.disabled) {
        button.setAttribute("data-disabled", "");
        button.setAttribute("disabled", "");
      }
      button.setAttribute("data-day", date.toLocaleDateString(props.locale));
      const selectedSingle = modifiers.selected && !modifiers.range_start && !modifiers.range_end && !modifiers.range_middle;
      for (const [name, v] of [
        ["data-selected-single", selectedSingle],
        ["data-range-start", modifiers.range_start],
        ["data-range-end", modifiers.range_end],
        ["data-range-middle", modifiers.range_middle],
      ]) {
        if (v !== undefined) button.setAttribute(name, String(v));
      }
      button.setAttribute("aria-label", label(true));
      button.append(dateLib.format(date, "d"));
      s.components.DayButton?.(button, { day, modifiers });
      td.append(button);
    } else if (!modifiers.hidden) {
      td.append(dateLib.format(day.date, "d"));
    }
    return td;
  }

  // Patches the live DOM to the new tree, like React's reconciliation keeps
  // the elements and with them the focus.
  // React's key of a day: its date and displayed month.
  const dayKey = (td) => td._templDay && `${format(td._templDay.date, "yyyy-MM-dd")}_${format(td._templDay.displayMonth, "yyyy-MM")}`;

  function morph(from, to) {
    if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName || (to.nodeName === "TD" && dayKey(from) !== dayKey(to))) {
      from.replaceWith(to);
      return;
    }
    if (from.nodeType === Node.TEXT_NODE) {
      if (from.data !== to.data) from.data = to.data;
      return;
    }
    // A mounted option keeps the selected attribute of its first render,
    // React sets the select's value afterwards.
    const keep = from.nodeName === "OPTION" ? "selected" : null;
    for (const { name } of [...from.attributes]) {
      if (name !== keep && !to.hasAttribute(name)) from.removeAttribute(name);
    }
    for (const { name, value } of [...to.attributes]) {
      if (name !== keep && from.getAttribute(name) !== value) from.setAttribute(name, value);
    }
    from._templDay = to._templDay;
    morphChildren(from, [...to.childNodes]);
    if (from.nodeName === "SELECT") from.value = to.value;
    if (from.nodeName === "BUTTON") from.disabled = to.hasAttribute("disabled");
  }

  function morphChildren(parent, next, skip = 0) {
    const current = [...parent.childNodes].slice(skip);
    next.forEach((node, i) => {
      if (current[i]) morph(current[i], node);
      else parent.append(node);
    });
    current.slice(next.length).forEach((n) => n.remove());
  }

  let rendering = false;
  // remount is a render of the owner: shadcn's Calendar passes Root and
  // DayButton as components defined inline, so every render of the owner
  // mounts the calendar anew and the focus falls to the body.
  function render(root, { remount = false } = {}) {
    if (rendering) return;
    rendering = true;
    try {
      if (remount) [...root.childNodes].slice(1).forEach((node) => node.remove());
      // The template stays the root's first child, the render follows it.
      morphChildren(root, build(root), 1);
      stateOf(root).serverRendered = false;
    } finally {
      rendering = false;
    }
    // DayButton's effect would focus the focused day, but shadcn's
    // CalendarDayButton never hands its ref to the Button: nothing moves the
    // focus.
  }

  // ----- events ---------------------------------------------------------------

  function emit(root, type, detail) {
    root.dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));
  }

  // useCalendar's goToMonth: a controlled month only reports the change.
  function goToMonth(root, date) {
    const s = stateOf(root);
    const { startOfMonth } = s.dateLib;
    let newMonth = startOfMonth(date);
    if (s.navStart && newMonth < startOfMonth(s.navStart)) newMonth = startOfMonth(s.navStart);
    if (s.navEnd && newMonth > startOfMonth(s.navEnd)) newMonth = startOfMonth(s.navEnd);
    if (!s.props.month) s.firstMonth = newMonth;
    render(root);
    emit(root, "calendar-month-change", { month: newMonth });
  }

  function dayOf(target) {
    const td = target.closest("td");
    return td?._templDay;
  }

  function setFocused(root, day) {
    stateOf(root).focused = day;
    render(root);
  }

  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const root = e.target.closest(ROOT);
    if (!root || !root._templCalendar) return;
    const s = stateOf(root);
    // Nav: the previous month button first, the next second.
    const navButton = e.target.closest("nav > button");
    if (navButton && root.contains(navButton)) {
      const month = navButton.previousElementSibling ? s.calendar.nextMonth : s.calendar.previousMonth;
      if (month) goToMonth(root, month);
      return;
    }
    const button = e.target.closest("td > button");
    const day = button && dayOf(button);
    if (!day || button.disabled) return;
    // handleDayClick
    e.preventDefault();
    e.stopPropagation();
    s.focused = day;
    const sel = selection(s);
    if (sel) s.selected = sel.select(day.date);
    render(root);
    if (sel) emit(root, "calendar-select", { selected: s.selected, triggerDate: day.date });
  });

  // The dropdowns: in a month's DropdownNav the months dropdown comes
  // first, the years dropdown second.
  document.addEventListener("change", (e) => {
    if (!(e.target instanceof Element) || e.target.tagName !== "SELECT") return;
    const root = e.target.closest(ROOT);
    if (!root || !root._templCalendar) return;
    const s = stateOf(root);
    const dropdownRoot = e.target.parentElement;
    const month = dropdownRoot.closest("nav ~ div");
    const index = [...month.parentElement.children].filter((c) => c.tagName !== "NAV").indexOf(month);
    const { startOfMonth, setYear, setMonth } = s.dateLib;
    const date = startOfMonth(s.calendar.months[index].date);
    const value = Number(e.target.value);
    goToMonth(root, dropdownRoot.previousElementSibling ? setYear(date, value) : setMonth(date, value));
  });

  document.addEventListener("focusin", (e) => {
    if (!(e.target instanceof Element) || !e.target.matches("td > button")) return;
    const root = e.target.closest(ROOT);
    const day = root && root._templCalendar && dayOf(e.target);
    if (!day) return;
    const s = stateOf(root);
    if (s.focused?.isEqualTo(day)) return;
    setFocused(root, day);
  });

  document.addEventListener("focusout", (e) => {
    if (!(e.target instanceof Element) || !e.target.matches("td > button")) return;
    const root = e.target.closest(ROOT);
    if (!root || !root._templCalendar || rendering) return;
    // useFocus's blur.
    const s = stateOf(root);
    s.lastFocused = s.focused;
    setFocused(root, undefined);
  });

  document.addEventListener("keydown", (e) => {
    if (!(e.target instanceof Element) || !e.target.matches("td > button")) return;
    const root = e.target.closest(ROOT);
    const day = root && root._templCalendar && dayOf(e.target);
    if (!day) return;
    const s = stateOf(root);
    const rtl = s.props.dir === "rtl";
    const keyMap = {
      ArrowLeft: [e.shiftKey ? "month" : "day", rtl ? "after" : "before"],
      ArrowRight: [e.shiftKey ? "month" : "day", rtl ? "before" : "after"],
      ArrowDown: [e.shiftKey ? "year" : "week", "after"],
      ArrowUp: [e.shiftKey ? "year" : "week", "before"],
      PageUp: [e.shiftKey ? "year" : "month", "before"],
      PageDown: [e.shiftKey ? "year" : "month", "after"],
      Home: ["startOfWeek", "before"],
      End: ["endOfWeek", "after"],
    };
    if (!keyMap[e.key]) return;
    e.preventDefault();
    e.stopPropagation();
    // useFocus's moveFocus
    const focusedDay = s.focused;
    if (!focusedDay) return;
    const [moveBy, moveDir] = keyMap[e.key];
    const nextFocus = getNextFocus(moveBy, moveDir, focusedDay, s.navStart, s.navEnd, s.props, s.dateLib);
    if (!nextFocus) return;
    // goToDay: navigate when the day is not in the calendar.
    const inCalendar = s.calendar.months.some((m) => m.weeks.some((w) => w.days.some((d) => d.isEqualTo(nextFocus))));
    s.focused = nextFocus;
    if (!inCalendar) goToMonth(root, nextFocus.date);
    else render(root);
  });

  window.templ.lifecycle.register(ROOT, { init: render });

  // The owner's API: setSelected and setMonth are the pendant of the
  // selected and month props a page re-renders the calendar with, so they
  // render like the owner (remount); update
  // takes formatters and components, the pendant of their functions.
  window.templ = window.templ || {};
  window.templ.calendar = {
    setSelected(root, selected) {
      stateOf(root).selected = selected;
      render(root, { remount: true });
    },
    setMonth(root, month) {
      const s = stateOf(root);
      if (s.props.month) s.props.month = s.dateLib.startOfMonth(month);
      else s.firstMonth = s.dateLib.startOfMonth(month);
      render(root, { remount: true });
    },
    update(root, { formatters, components } = {}) {
      const s = stateOf(root);
      if (formatters) s.formatters = { ...s.formatters, ...formatters };
      if (components) s.components = { ...s.components, ...components };
      render(root);
    },
  };
})();

// components/chart/chart.js
/**
 * shadcn-templ chart - client renderer.
 *
 * The server emits the chart model as JSON; this module is the pendant of
 * Recharts in the browser and draws everything. It is a literal port of
 * the parts of the reference libraries the chart components need:
 * - recharts ResponsiveContainer: render at the container's real pixel
 *   size via ResizeObserver, so bars, radii and text keep their sizes.
 * - recharts-scale getNiceTickValues: the radar domain and tick values.
 * - recharts CartesianAxis preserveEnd: tick culling with measured label
 *   sizes and minTickGap.
 * - d3-shape: curveNatural, curveLinear, curveStep and stackOffsetExpand.
 * - d3-array ticks: the grid angles of a radial chart, whose angle axis
 *   has no tick count and so falls back to d3's default ten.
 * - recharts Sector: the sector path and its rounded corners, plus
 *   getBarPosition and computeRadialBarDataItems for the radial rings.
 * - react-smooth: entrance and update animations with the CSS ease bezier,
 *   the from state paints synchronously on mount and the clock starts on
 *   the first real frame.
 * - shadcn ChartTooltipContent and ChartStyle: tooltip markup, classes and
 *   the per chart color variables.
 * Optional model fields carry Recharts' prop defaults at the JSON boundary
 * (xAxisHeight 0, minTickGap 5, tickCount 5, innerRadius 0).
 */

const TOOLTIP_CLASS = "border-border/50 bg-background gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl grid min-w-32 items-start";

/* ---------------------------------------------------------------- */
/* Geometry (ports of the Go engine)                                */
/* ---------------------------------------------------------------- */

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function fmtF(v) {
  return String(Math.round(v * 1000) / 1000);
}

function getDigitCount(v) {
  if (v === 0) return 1;
  return Math.floor(Math.log10(Math.abs(v))) + 1;
}

function adaptiveStep(rough, correction) {
  if (rough <= 0) return 0;
  const digitCount = getDigitCount(rough);
  const digitCountValue = Math.pow(10, digitCount);
  const stepRatio = rough / digitCountValue;
  const scale = digitCount !== 1 ? 0.05 : 0.1;
  return (Math.ceil(stepRatio / scale) + correction) * scale * digitCountValue;
}

/* recharts-scale getFormatStep: the step between two ticks that reads
 * well (10, 20, 25). */
function getFormatStep(roughStep, allowDecimals, correctionFactor) {
  if (roughStep <= 0) return 0;
  const digitCount = getDigitCount(roughStep);
  const digitCountValue = Math.pow(10, digitCount);
  const stepRatio = roughStep / digitCountValue;
  const stepRatioScale = digitCount !== 1 ? 0.05 : 0.1;
  const amendStepRatio = (Math.ceil(stepRatio / stepRatioScale) + correctionFactor) * stepRatioScale;
  const formatStep = amendStepRatio * digitCountValue;
  return allowDecimals ? formatStep : Math.ceil(formatStep);
}

/* recharts-scale calculateStep: zero is always a tick when the interval
 * contains it, and the step grows until the ticks cover the interval. */
function calculateStep(min, max, tickCount, allowDecimals, correctionFactor = 0) {
  if (!Number.isFinite((max - min) / (tickCount - 1))) {
    return { step: 0, tickMin: 0, tickMax: 0 };
  }
  const step = getFormatStep((max - min) / (tickCount - 1), allowDecimals, correctionFactor);
  let middle;
  if (min <= 0 && max >= 0) {
    middle = 0;
  } else {
    middle = (min + max) / 2;
    middle = middle - (middle % step);
  }
  let belowCount = Math.ceil((middle - min) / step);
  let upCount = Math.ceil((max - middle) / step);
  const scaleCount = belowCount + upCount + 1;
  if (scaleCount > tickCount) {
    return calculateStep(min, max, tickCount, allowDecimals, correctionFactor + 1);
  }
  if (scaleCount < tickCount) {
    upCount = max > 0 ? upCount + (tickCount - scaleCount) : upCount;
    belowCount = max > 0 ? belowCount : belowCount + (tickCount - scaleCount);
  }
  return { step, tickMin: middle - belowCount * step, tickMax: middle + upCount * step };
}

/* recharts-scale getNiceTickValues: the tick values of an interval, with
 * the count guaranteed. */
function niceTickValues(min, max, tickCount = 6, allowDecimals = true) {
  const count = Math.max(tickCount, 2);
  if (min === max) return [min];
  const { step, tickMin, tickMax } = calculateStep(min, max, count, allowDecimals);
  if (step <= 0) return [0];
  const values = [];
  for (let v = tickMin; v <= tickMax + 0.1 * step; v += step) values.push(v);
  return values;
}

function linearY(v, dmax, top, height) {
  if (dmax === 0) return top + height;
  return top + height - (v / dmax) * height;
}

/* expandValues normalizes stacked values per index to a total of 1
 * (d3-shape stackOffsetExpand behind Recharts' "expand"). */
function expandValues(series) {
  const n = series[0].values.length;
  const vals = series.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const s of series) if (!s.hidden) sum += s.values[i];
    if (sum > 0) {
      series.forEach((s, si) => {
        if (!s.hidden) vals[si][i] = s.values[i] / sum;
      });
    }
  }
  return vals;
}

/* domainTicks computes a model's nice tick values (stacked aware); the
 * domain spans from the first to the last tick, like Recharts. */
function domainTicks(m, tickCount = 5) {
  if (m.stackOffset === "expand") {
    return Array.from({ length: tickCount }, (_, i) => i / (tickCount - 1));
  }
  let max = 0;
  let min = 0;
  const n = m.series[0].values.length;
  if (m.stacked) {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (const s of m.series) sum += s.values[i];
      if (sum > max) max = sum;
      if (sum < min) min = sum;
    }
  } else {
    for (const s of m.series) {
      for (const v of s.values) {
        if (v > max) max = v;
        if (v < min) min = v;
      }
    }
  }
  return niceTickValues(min, max, tickCount);
}

/* valueScale maps a value onto its pixel position. With negative values
 * the domain spans [min, max] and the zero baseline sits inside the plot,
 * like Recharts' linear scale. */
function valueScale(m, start, length) {
  const [min, max] = m.domain;
  const span = max - min || 1;
  return {
    max,
    min,
    // pos returns the pixel of a value along the axis from start.
    pos: (v) => start + length - ((v - min) / span) * length,
    zero: start + length - ((0 - min) / span) * length,
  };
}

function barPositions(band, categoryGap, count) {
  const gap = categoryGap * band;
  let realBarGap = 4;
  if (band - 2 * gap - (count - 1) * realBarGap <= 0) realBarGap = 0;
  let size = (band - 2 * gap - (count - 1) * realBarGap) / count;
  if (size > 1) size = Math.round(size);
  const offsets = [];
  for (let i = 0; i < count; i++) offsets.push(gap + (size + realBarGap) * i);
  return [offsets, size];
}

/* getRectanglePath from Recharts' Rectangle: the radius is one value for
 * all corners or four values starting at the top left, clamped to half the
 * rectangle. */
function roundedBarPath(x, y, w, h, radius) {
  const corners = Array.isArray(radius) ? radius : [radius || 0];
  const [tl, tr, br, bl] = corners.length === 4 ? corners : [corners[0] || 0, corners[0] || 0, corners[0] || 0, corners[0] || 0];
  const max = Math.min(Math.abs(w) / 2, Math.abs(h) / 2);
  const c = [tl, tr, br, bl].map((v) => Math.max(0, Math.min(v, max)));
  if (c.every((v) => v === 0)) {
    return `M ${fmtF(x)},${fmtF(y)} h ${fmtF(w)} v ${fmtF(h)} h ${fmtF(-w)} Z`;
  }
  return (
    `M ${fmtF(x)},${fmtF(y + c[0])} a ${fmtF(c[0])},${fmtF(c[0])} 0 0 1 ${fmtF(c[0])},${fmtF(-c[0])} ` +
    `h ${fmtF(w - c[0] - c[1])} a ${fmtF(c[1])},${fmtF(c[1])} 0 0 1 ${fmtF(c[1])},${fmtF(c[1])} ` +
    `v ${fmtF(h - c[1] - c[2])} a ${fmtF(c[2])},${fmtF(c[2])} 0 0 1 ${fmtF(-c[2])},${fmtF(c[2])} ` +
    `h ${fmtF(-(w - c[2] - c[3]))} a ${fmtF(c[3])},${fmtF(c[3])} 0 0 1 ${fmtF(-c[3])},${fmtF(-c[3])} Z`
  );
}

function naturalControls(x) {
  const n = x.length - 1;
  const a = new Array(n);
  const b = new Array(n);
  const r = new Array(n);
  a[0] = 0;
  b[0] = 2;
  r[0] = x[0] + 2 * x[1];
  for (let i = 1; i < n - 1; i++) {
    a[i] = 1;
    b[i] = 4;
    r[i] = 4 * x[i] + 2 * x[i + 1];
  }
  a[n - 1] = 2;
  b[n - 1] = 7;
  r[n - 1] = 8 * x[n - 1] + x[n];
  for (let i = 1; i < n; i++) {
    const m = a[i] / b[i - 1];
    b[i] -= m;
    r[i] -= m * r[i - 1];
  }
  a[n - 1] = r[n - 1] / b[n - 1];
  for (let i = n - 2; i >= 0; i--) {
    a[i] = (r[i] - a[i + 1]) / b[i];
  }
  b[n - 1] = (x[n] + a[n - 1]) / 2;
  for (let i = 0; i < n - 1; i++) {
    b[i] = 2 * x[i + 1] - a[i + 1];
  }
  return [a, b];
}

function naturalPath(xs, ys) {
  if (xs.length < 2) return "";
  const [cx1, cx2] = naturalControls(xs);
  const [cy1, cy2] = naturalControls(ys);
  let d = `M${fmtF(xs[0])},${fmtF(ys[0])}`;
  for (let i = 0; i < xs.length - 1; i++) {
    d += `C${fmtF(cx1[i])},${fmtF(cy1[i])},${fmtF(cx2[i])},${fmtF(cy2[i])},${fmtF(xs[i + 1])},${fmtF(ys[i + 1])}`;
  }
  return d;
}

/* d3-shape curveLinear. */
function linearPath(xs, ys) {
  if (xs.length < 2) return "";
  let d = `M${fmtF(xs[0])},${fmtF(ys[0])}`;
  for (let i = 1; i < xs.length; i++) {
    d += `L${fmtF(xs[i])},${fmtF(ys[i])}`;
  }
  return d;
}

/* d3-shape curveStep (t = 0.5): y switches at the midpoint, ends on the
 * last point. */
function stepPath(xs, ys) {
  if (xs.length < 2) return "";
  let d = `M${fmtF(xs[0])},${fmtF(ys[0])}`;
  for (let i = 1; i < xs.length; i++) {
    const x1 = (xs[i - 1] + xs[i]) / 2;
    d += `L${fmtF(x1)},${fmtF(ys[i - 1])}L${fmtF(x1)},${fmtF(ys[i])}`;
  }
  d += `L${fmtF(xs[xs.length - 1])},${fmtF(ys[ys.length - 1])}`;
  return d;
}

/* d3-shape curveMonotoneX (Steffen 1990 monotone Hermite interpolation),
 * Recharts' type="monotone". */
function monotonePath(xs, ys) {
  if (xs.length < 2) return "";
  const sign = (x) => (x < 0 ? -1 : 1);
  const slope3 = (x0, y0, x1, y1, x2, y2) => {
    const h0 = x1 - x0;
    const h1 = x2 - x1;
    const s0 = (y1 - y0) / (h0 || (h1 < 0 && -0));
    const s1 = (y2 - y1) / (h1 || (h0 < 0 && -0));
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  };
  const slope2 = (x0, y0, x1, y1, t) => {
    const h = x1 - x0;
    return h ? (3 * (y1 - y0) / h - t) / 2 : t;
  };
  const bezier = (x0, y0, x1, y1, t0, t1) => {
    const dx = (x1 - x0) / 3;
    return `C${fmtF(x0 + dx)},${fmtF(y0 + dx * t0)},${fmtF(x1 - dx)},${fmtF(y1 - dx * t1)},${fmtF(x1)},${fmtF(y1)}`;
  };
  let d = `M${fmtF(xs[0])},${fmtF(ys[0])}`;
  let t0 = NaN;
  for (let i = 1; i < xs.length; i++) {
    let t1;
    if (i < xs.length - 1) {
      t1 = slope3(xs[i - 1], ys[i - 1], xs[i], ys[i], xs[i + 1], ys[i + 1]);
    } else {
      t1 = slope2(xs[i - 1], ys[i - 1], xs[i], ys[i], t0);
    }
    if (i === 1) t0 = slope2(xs[0], ys[0], xs[1], ys[1], t1);
    d += bezier(xs[i - 1], ys[i - 1], xs[i], ys[i], t0, t1);
    t0 = t1;
  }
  return d;
}

/* isGap says whether a series has no value at a row. */
function isGap(s, i) {
  return !!(s.gaps && s.gaps[i]);
}

/* gappedPath draws one subpath per run of values, the pendant of
 * connectNulls off: the curve breaks at every gap. */
function gappedPath(curve, xs, ys, gaps) {
  if (!gaps) return curvePath(curve, xs, ys);
  let d = "";
  let start = 0;
  for (let i = 0; i <= xs.length; i++) {
    if (i < xs.length && !gaps[i]) continue;
    if (i === start + 1) d += `M${fmtF(xs[start])},${fmtF(ys[start])}Z`;
    else if (i > start) d += curvePath(curve, xs.slice(start, i), ys.slice(start, i));
    start = i + 1;
  }
  return d;
}

function gappedAreaPath(curve, xs, top, base, gaps) {
  if (!gaps) return areaPathBetween(curve, xs, top, base);
  let d = "";
  let start = 0;
  for (let i = 0; i <= xs.length; i++) {
    if (i < xs.length && !gaps[i]) continue;
    if (i === start + 1) d += `M${fmtF(xs[start])},${fmtF(top[start])}L${fmtF(xs[start])},${fmtF(base[start])}Z`;
    else if (i > start) d += areaPathBetween(curve, xs.slice(start, i), top.slice(start, i), base.slice(start, i));
    start = i + 1;
  }
  return d;
}

function curvePath(curve, xs, ys) {
  if (curve === "linear") return linearPath(xs, ys);
  if (curve === "step") return stepPath(xs, ys);
  if (curve === "monotone") return monotonePath(xs, ys);
  return naturalPath(xs, ys);
}

/* Recharts' Text verticalAnchor as an SVG dy: the anchor names where the
 * text box sits relative to y. */
function verticalAnchorDy(anchor) {
  if (anchor === "start") return "0.71em";
  if (anchor === "middle") return "0.355em";
  return "0";
}

/* pathLength measures a path string like Recharts measures the rendered
 * curve for the line entrance (strokeDasharray animation). */
let lengthPath = null;
function pathLength(d) {
  if (!lengthPath) {
    lengthPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  }
  lengthPath.setAttribute("d", d);
  return lengthPath.getTotalLength();
}

function areaPathBetween(curve, xs, ysTop, ysBase) {
  const rx = [...xs].reverse();
  const rb = [...ysBase].reverse();
  const base = curvePath(curve, rx, rb);
  return curvePath(curve, xs, ysTop) + "L" + base.slice(1) + "Z";
}

/* preserveEnd tick culling with real text measurement: Recharts'
 * getStringSize measures the label in a hidden span in <body>. */
const SPAN_STYLE = {
  position: "absolute",
  top: "-20000px",
  left: 0,
  padding: 0,
  margin: 0,
  border: "none",
  whiteSpace: "pre",
};
const MEASUREMENT_SPAN_ID = "recharts_measurement_span";
function getStringSize(label, refEl) {
  let measurementSpan = document.getElementById(MEASUREMENT_SPAN_ID);
  if (!measurementSpan) {
    measurementSpan = document.createElement("span");
    measurementSpan.setAttribute("id", MEASUREMENT_SPAN_ID);
    measurementSpan.setAttribute("aria-hidden", "true");
    document.body.appendChild(measurementSpan);
  }
  const cs = getComputedStyle(refEl);
  Object.assign(measurementSpan.style, SPAN_STYLE, { fontSize: cs.fontSize, letterSpacing: cs.letterSpacing });
  measurementSpan.textContent = `${label}`;
  const rect = measurementSpan.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

function measureLabel(label, refEl) {
  return getStringSize(label, refEl).width;
}

/* The label height Recharts reads from the DOM, the same measurement. */
function measureLabelHeight(label, refEl) {
  return getStringSize(label, refEl).height;
}

function preserveEndTicks(coords, sizes, start, end, minTickGap) {
  let sign = 1;
  if (coords.length >= 2 && coords[1] < coords[0]) sign = -1;
  const kept = [];
  for (let i = coords.length - 1; i >= 0; i--) {
    const size = sizes[i];
    let tickCoord = coords[i];
    if (i === coords.length - 1) {
      const gap = sign * (tickCoord + (sign * size) / 2 - end);
      if (gap > 0) tickCoord -= gap * sign;
    }
    if (sign * tickCoord < sign * start || sign * tickCoord > sign * end) continue;
    if (sign * (tickCoord - (sign * size) / 2 - start) >= 0 && sign * (tickCoord + (sign * size) / 2 - end) <= 0) {
      end = tickCoord - sign * (size / 2 + minTickGap);
      kept.push({ index: i, coord: tickCoord });
    }
  }
  return kept.reverse();
}

/* Recharts' CartesianAxis tickSize: the tick line length, and part of the
 * label offset even when the line is hidden. */
const TICK_SIZE = 6;

/* ---------------------------------------------------------------- */
/* Rendering                                                        */
/* ---------------------------------------------------------------- */

let uid = 0;

/* The panel is the chart's recharts-wrapper: ResponsiveContainer measures
 * its container and the chart renders at that size. */
function responsiveContainerOf(panel) {
  return panel.closest(".recharts-responsive-container");
}

function wrapperSize(panel) {
  const box = responsiveContainerOf(panel);
  const W = box.clientWidth;
  const H = box.clientHeight;
  panel.setAttribute("width", String(W));
  panel.setAttribute("height", String(H));
  panel.style.width = `${W}px`;
  panel.style.height = `${H}px`;
  return { W, H };
}

/* swapSVG applies a newly built SVG to the panel. While the structure is
 * unchanged (animation frames) it only syncs attributes and text in
 * place, like React's reconciliation in Recharts, so frames never churn
 * DOM nodes. */
function swapSVG(panel, svgString) {
  const old = panel.querySelector("svg.recharts-surface");
  if (!old) {
    panel.insertAdjacentHTML("beforeend", svgString);
    return;
  }
  // Hover overlays (cursor band, active dots) are transient additions,
  // drop them before comparing so animation frames keep the fast path.
  old.querySelectorAll(".recharts-tooltip-cursor").forEach((c) => c.parentElement.remove());
  old.querySelectorAll(".recharts-active-dots").forEach((d) => d.remove());
  const tpl = document.createElement("template");
  tpl.innerHTML = svgString;
  const next = tpl.content.firstElementChild;
  const a = old.querySelectorAll("*");
  const b = next.querySelectorAll("*");
  if (a.length !== b.length) {
    old.replaceWith(next);
    return;
  }
  syncAttrs(old, next);
  for (let i = 0; i < a.length; i++) {
    if (a[i].tagName !== b[i].tagName) {
      old.replaceWith(next);
      return;
    }
    syncAttrs(a[i], b[i]);
    if (b[i].childElementCount === 0 && a[i].textContent !== b[i].textContent) {
      a[i].textContent = b[i].textContent;
    }
  }
}

function syncAttrs(el, src) {
  for (const attr of src.attributes) {
    if (el.getAttribute(attr.name) !== attr.value) {
      el.setAttribute(attr.name, attr.value);
    }
  }
}

// Recharts 2.15.4 Line.repeat and Line.getStrokeDasharray: retain the
// user's pattern inside the animated sweep.
function repeat(lines, count) {
  const linesUnit = lines.length % 2 !== 0 ? [...lines, 0] : lines;
  let result = [];
  for (let i = 0; i < count; ++i) result = [...result, ...linesUnit];
  return result;
}

function generateSimpleStrokeDasharray(totalLength, length) {
  return `${length}px ${totalLength - length}px`;
}

function getStrokeDasharray(length, totalLength, lines) {
  const lineLength = lines.reduce((pre, next) => pre + next);
  if (!lineLength) return generateSimpleStrokeDasharray(totalLength, length);
  const count = Math.floor(length / lineLength);
  const remainLength = length % lineLength;
  const restLength = totalLength - length;
  let remainLines = [];
  for (let i = 0, sum = 0; i < lines.length; sum += lines[i], ++i) {
    if (sum + lines[i] > remainLength) {
      remainLines = [...lines.slice(0, i), remainLength - sum];
      break;
    }
  }
  const emptyLines = remainLines.length % 2 === 0 ? [0, restLength] : [restLength];
  return [...repeat(lines, count), ...remainLines, ...emptyLines].map(line => `${line}px`).join(", ");
}

/* CSS 'ease' (cubic-bezier(0.25, 0.1, 0.25, 1)), Recharts' default
 * animation easing. */
function cssEase(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  let lo = 0;
  let hi = 1;
  // Solve x(u) = t for u, then return y(u).
  const bx = (u) => 3 * u * (1 - u) * (1 - u) * 0.25 + 3 * u * u * (1 - u) * 0.25 + u * u * u;
  const by = (u) => 3 * u * (1 - u) * (1 - u) * 0.1 + 3 * u * u * (1 - u) * 1 + u * u * u;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (bx(mid) < t) lo = mid;
    else hi = mid;
  }
  return by((lo + hi) / 2);
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* The Recharts entrance animation: bars grow from the baseline over
 * 400ms, areas reveal left to right and pies sweep over 1500ms.
 * Like react-smooth, the from state paints synchronously on mount (axes
 * and grid are visible immediately) and the clock starts on the first
 * real frame, so charts in throttled frames play the full entrance the
 * moment frames arrive instead of getting stuck blank. */
function animateChart(panel, m, state, render) {
  if (reducedMotion.matches) {
    render(1);
    return;
  }
  const duration = m.kind === "bar" ? 400 : 1500;
  render(0);
  let beginTime;
  const frame = (now) => {
    if (!beginTime) beginTime = now;
    const alpha = cssEase(Math.min(1, (now - beginTime) / duration));
    render(alpha);
    if (alpha < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* The Recharts update animation: every graphical item interpolates its
 * previous points into the new ones in pixel space, index mapped by
 * prevPointsDiffFactor when the point count changed. */
function morphChart(panel, m, state, render, prevPoints) {
  if (reducedMotion.matches) {
    render(1);
    return;
  }
  const duration = m.kind === "bar" ? 400 : 1500;
  const paint = (t) => {
    state.morph = t < 1 ? { prev: prevPoints, t } : null;
    render(1);
  };
  // Like the entrance: the previous state paints synchronously, the clock
  // starts on the first real frame.
  paint(0);
  let beginTime;
  const frame = (now) => {
    if (!beginTime) beginTime = now;
    const t = cssEase(Math.min(1, (now - beginTime) / duration));
    paint(t);
    if (t < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* interpolate of Recharts' DataUtils. */
function interpolate(start, end, t) {
  if (start == null) return end;
  return start + (end - start) * t;
}

/* morphPoints maps a series' points onto the previous ones the way
 * Recharts does: prevPointsDiffFactor picks the previous index. */
function morphPoints(morph, si, coords, key) {
  if (!morph || !morph.prev || !morph.prev[key] || !morph.prev[key][si]) return coords;
  const prev = morph.prev[key][si];
  const factor = prev.length / coords.length;
  return coords.map((v, i) => {
    const p = prev[Math.floor(i * factor)];
    return p == null ? v : interpolate(p, v, morph.t);
  });
}

function renderCartesian(panel, m, state, alpha = 1) {
  const { W, H } = wrapperSize(panel);
  if (!W || !H) return;
  const legendHeight = legendSize(panel, m);

  const vertical = m.layout === "vertical";
  // selectChartOffsetInternal: the axes add to the margins, the legend box
  // adds to the bottom (or the top with verticalAlign "top", Recharts'
  // appendOffsetOfLegend), and the plot never goes negative.
  const yAxisW = m.yAxisWidth || 0;
  const plotX = m.marginLeft + yAxisW;
  const plotY = m.marginTop + (m.legendVAlign === "top" ? legendHeight : 0);
  const plotW = Math.max(W - m.marginLeft - m.marginRight - yAxisW, 0);
  const plotH = Math.max(H - m.marginTop - m.marginBottom - (m.xAxisHeight || 0) - legendHeight, 0);
  const plotBottom = plotY + plotH;
  const n = m.labels.length;

  // During a morph the scale is pinned to the target domain like
  // Recharts, which interpolates pixel positions on the new scale.
  const ticks = m.ticks;
  const [domainMin, domainMax] = m.domain;

  // Category positions: band centers for bars, evenly spaced points for
  // lines and areas.
  const catStart = vertical ? plotY : plotX;
  const catLength = vertical ? plotH : plotW;
  const bandSize = m.kind === "bar" ? catLength / n : 0;
  // XAxis reversed: the range runs from the right, category i sits at the
  // position of n - 1 - i.
  const reversed = !!m.xReversed && !vertical;
  const catSlot = (i) => (reversed ? n - 1 - i : i);
  const cats = [];
  for (let i = 0; i < n; i++) {
    cats.push(m.kind === "bar" ? catStart + catSlot(i) * bandSize + bandSize / 2 : plotX + (catSlot(i) * plotW) / (n - 1));
  }

  // Explicit pixel size like Recharts' Surface: the svg never stretches
  // between resize frames, every frame lays out fresh. The accessibility
  // layer puts Recharts' role and tabIndex on the surface; it is on unless
  // the chart opted out, Recharts' accessibilityLayer !== false.
  const a11y = m.accessibilityLayer !== false ? ` role="application" tabindex="0"` : "";
  let svg = `<svg class="recharts-surface"${a11y} width="${fmtF(W)}" height="${fmtF(H)}" viewBox="0 0 ${fmtF(W)} ${fmtF(H)}" style="width: 100%; height: 100%; display: block;">`;

  if (m.defs && m.defs.length) {
    svg += "<defs>";
    for (const g of m.defs) {
      // The stops are raw markup from the demo, passed through verbatim
      // like Recharts passes defs children through.
      svg += `<linearGradient id="${state.uid}-${g.ID}" x1="${g.X1}" y1="${g.Y1}" x2="${g.X2}" y2="${g.Y2}">${g.Stops || ""}</linearGradient>`;
    }
    svg += "</defs>";
  }

  if (yAxisW > 0 && vertical) {
    // Vertical layout: the y axis carries the category labels.
    const ySizes = cats.map((_, i) => measureLabelHeight(m.labels[i], panel));
    const labelX = plotX - TICK_SIZE - (m.yAxisMargin || 0);
    svg += `<g class="recharts-layer recharts-cartesian-axis recharts-yAxis yAxis"><g class="recharts-cartesian-axis-ticks">`;
    // The category coordinates ascend downwards, so the bounds run from
    // the top of the surface to its bottom.
    for (const tk of preserveEndTicks(cats, ySizes, 0, H, m.minTickGap || 5)) {
      svg += `<g class="recharts-layer recharts-cartesian-axis-tick"><text orientation="left" width="${fmtF(yAxisW)}" x="${fmtF(labelX)}" y="${fmtF(tk.coord)}" stroke="none" fill="#666" class="recharts-text recharts-cartesian-axis-tick-value" text-anchor="end"><tspan dy="0.355em">${m.labels[tk.index]}</tspan></text></g>`;
    }
    svg += "</g></g>";
  } else if (yAxisW > 0) {
    const yCoords = ticks.map((tv) => linearY(tv - domainMin, domainMax - domainMin, plotY, plotH));
    const ySizes = ticks.map((_, i) => measureLabelHeight(m.tickLabels[i], panel));
    const labelX = plotX - TICK_SIZE - (m.yAxisMargin || 0);
    svg += `<g class="recharts-layer recharts-cartesian-axis recharts-yAxis yAxis">`;
    if (m.yAxisLine) {
      svg += `<line orientation="left" class="recharts-cartesian-axis-line" stroke="#666" fill="none" x1="${fmtF(plotX)}" y1="${fmtF(plotY)}" x2="${fmtF(plotX)}" y2="${fmtF(plotBottom)}"/>`;
    }
    svg += `<g class="recharts-cartesian-axis-ticks">`;
    for (const tk of preserveEndTicks(yCoords, ySizes, H, 0, m.minTickGap || 5)) {
      svg += `<g class="recharts-layer recharts-cartesian-axis-tick">`;
      if (m.yTickLine) {
        svg += `<line orientation="left" class="recharts-cartesian-axis-tick-line" stroke="#666" fill="none" x1="${fmtF(plotX - TICK_SIZE)}" y1="${fmtF(yCoords[tk.index])}" x2="${fmtF(plotX)}" y2="${fmtF(yCoords[tk.index])}"/>`;
      }
      svg += `<text orientation="left" width="${fmtF(yAxisW)}" x="${fmtF(labelX)}" y="${fmtF(tk.coord)}" stroke="none" fill="#666" class="recharts-text recharts-cartesian-axis-tick-value" text-anchor="end"><tspan dy="0.355em">${escapeHTML(m.tickLabels[tk.index])}</tspan></text></g>`;
    }
    svg += "</g></g>";
  }

  if (m.grid) {
    // Recharts draws a line per tick of the value axis and per category of
    // the other one; both directions default to on. Without a visible value
    // axis its implicit one still measures the tick labels.
    if (!(yAxisW > 0)) ticks.forEach((tv, i) => measureLabelHeight(m.tickLabels?.[i] ?? tv, panel));
    const valueCoords = ticks.map((tv) => {
      const p = linearY(tv - domainMin, domainMax - domainMin, vertical ? plotX : plotY, vertical ? plotW : plotH);
      return vertical ? plotX + plotW - (p - plotX) : p;
    });
    svg += `<g class="recharts-layer recharts-cartesian-grid">`;
    if (m.gridHorizontal) {
      svg += `<g class="recharts-cartesian-grid-horizontal">`;
      for (const y of vertical ? cats : valueCoords) {
        svg += `<line stroke="#ccc" fill="none" x1="${fmtF(plotX)}" y1="${fmtF(y)}" x2="${fmtF(plotX + plotW)}" y2="${fmtF(y)}"/>`;
      }
      svg += "</g>";
    }
    if (m.gridVertical) {
      svg += `<g class="recharts-cartesian-grid-vertical">`;
      for (const x of vertical ? valueCoords : cats) {
        svg += `<line stroke="#ccc" fill="none" x1="${fmtF(x)}" y1="${fmtF(plotY)}" x2="${fmtF(x)}" y2="${fmtF(plotBottom)}"/>`;
      }
      svg += "</g>";
    }
    svg += "</g>";
  }

  if (m.allowDataOverflow) {
    const id = `${state.uid}-overflow`;
    svg += `<defs><clipPath id="${id}"><rect x="${fmtF(vertical ? plotX : plotX - plotW / 2)}" y="${fmtF(vertical ? plotY - plotH / 2 : plotY)}" width="${fmtF(vertical ? plotW : plotW * 2)}" height="${fmtF(vertical ? plotH * 2 : plotH)}"/></clipPath></defs><g clip-path="url(#${id})">`;
  }
  let xs = [];
  let band = 0;
  // The update-animation sources, Recharts' prevPoints/prevData: full
  // point geometry per series (xs and tops for curves, the signed
  // rectangles for bars, the numeric base line for areas).
  state.points = { tops: [], xs: [], rects: [], base: plotBottom };
  const vals = m.stackOffset === "expand" ? expandValues(m.series) : m.series.map((s) => s.values);

  if (m.kind === "bar") {
    // The category axis runs along x, or along y when the layout is
    // vertical and the bars grow to the right.
    band = bandSize;
    // Stacked bars share one slot per category, like Recharts' stackId.
    const slots = m.stacked ? 1 : m.series.filter(s => !s.hidden).length;
    const [offsets, barSize] = barPositions(band, m.categoryGap, slots);
    const scale = valueScale(m, vertical ? plotX : plotY, vertical ? plotW : plotH);
    // In a vertical layout the value axis grows from left to right, so the
    // scale is mirrored around the plot.
    const valuePos = (v) => (vertical ? plotX + plotW - (scale.pos(v) - plotX) : scale.pos(v));
    const zero = vertical ? plotX + plotW - (scale.zero - plotX) : scale.zero;

    let visibleIndex = 0;
    const stackBase = new Array(n).fill(0);
    state.tops = [];
    for (let si = 0; si < m.series.length; si++) {
      const s = m.series[si];
      if (s.hidden) {
        state.tops.push([]);
        state.points.rects.push([]);
        continue;
      }
      const slot = m.stacked ? 0 : visibleIndex++;

      const tops = [];
      const rects = [];
      // Recharts' Bar geometry keeps the rectangle signed: the origin is
      // the value end and the size runs back to the baseline, so negative
      // bars carry a negative size. Label positions read those signs.
      const rectPos = [];
      const rectSize = [];
      svg += `<g class="recharts-layer recharts-bar"><g class="recharts-layer recharts-bar-rectangles">`;
      for (let i = 0; i < n; i++) {
        const raw = vals[si][i];
        const from = m.stacked ? stackBase[i] : 0;
        const to = m.stacked ? stackBase[i] + raw : raw;
        const base = valuePos(from);
        const end = valuePos(to);
        const cat = catStart + catSlot(i) * band + offsets[slot];
        // The signed rectangle like Recharts computes it: the origin sits
        // at the value end and the size runs back to the baseline.
        let rect = vertical
          ? { x: base, y: cat, width: end - base, height: barSize }
          : { x: cat, y: end, width: barSize, height: base - end };
        // renderRectanglesWithAnimation: with a previous rectangle at the
        // same index all four sides interpolate; without one the bar plays
        // the entrance at the animation clock instead.
        if (state.morph) {
          const prevRects = state.morph.prev.rects && state.morph.prev.rects[si];
          const prev = prevRects && prevRects[i];
          const t = state.morph.t;
          if (prev) {
            rect = {
              x: interpolate(prev.x, rect.x, t),
              y: interpolate(prev.y, rect.y, t),
              width: interpolate(prev.width, rect.width, t),
              height: interpolate(prev.height, rect.height, t),
            };
          } else if (vertical) {
            rect.width = rect.width * t;
          } else {
            const h = rect.height * t;
            rect = { ...rect, y: rect.y + rect.height - h, height: h };
          }
        }
        // The entrance grows the height from the baseline, vertical the
        // width, Recharts' no-prev branch driven by the entrance clock.
        if (alpha < 1) {
          if (vertical) {
            rect.width = rect.width * alpha;
          } else {
            const h = rect.height * alpha;
            rect = { ...rect, y: rect.y + rect.height - h, height: h };
          }
        }
        const fill = (s.cells && s.cells[i]) || s.color;
        const active = s.activeIndex != null && s.activeIndex === i && s.activeBar;
        let attrs = `fill="${fill}"`;
        if (active) {
          const ab = s.activeBar;
          attrs += ` fill-opacity="${fmtF(ab.FillOpacity || 1)}" stroke="${ab.Stroke || fill}"`;
          if (ab.StrokeDasharray) attrs += ` stroke-dasharray="${fmtF(ab.StrokeDasharray)}"`;
          if (ab.StrokeDashoffset) attrs += ` stroke-dashoffset="${fmtF(ab.StrokeDashoffset)}"`;
          if (s.strokeWidth) attrs += ` stroke-width="${fmtF(s.strokeWidth)}"`;
        }
        let d;
        if (vertical) {
          d = roundedBarPath(Math.min(rect.x, rect.x + rect.width), rect.y, Math.abs(rect.width), rect.height, s.radius);
        } else {
          d = roundedBarPath(rect.x, Math.min(rect.y, rect.y + rect.height), rect.width, Math.abs(rect.height), s.radius);
        }
        tops.push(vertical ? rect.x + rect.width : rect.y);
        rectPos.push(vertical ? rect.x : rect.y);
        rectSize.push(vertical ? rect.width : rect.height);
        rects.push(rect);
        svg += `<g class="recharts-layer recharts-bar-rectangle"><path class="recharts-rectangle" ${attrs} d="${d}"/></g>`;
        if (m.stacked) stackBase[i] = to;
      }
      svg += "</g>";
      // Label lists paint after the entrance and after an update morph,
      // like Recharts gates them on isAnimationFinished.
      if (alpha >= 1 && !state.morph && s.labelLists) {
        for (const ll of s.labelLists) {
          svg += `<g class="recharts-layer recharts-label-list">`;
          for (let i = 0; i < n; i++) {
            const catCenter = catStart + catSlot(i) * band + offsets[slot] + barSize / 2;
            const offset = ll.offset || 5;
            // getAttrsOfCartesianLabel: the sign of the rectangle flips the
            // offset and the anchor, so a negative bar labels below its end.
            let x, y, anchor, vAnchor;
            if (vertical) {
              const width = rectSize[i];
              const sign = width >= 0 ? 1 : -1;
              y = catCenter;
              vAnchor = "middle";
              anchor = sign > 0 ? "start" : "end";
              x = ll.position === "right" ? rectPos[i] + width + sign * offset : rectPos[i] + sign * offset;
            } else {
              const height = rectSize[i];
              const sign = height >= 0 ? 1 : -1;
              x = catCenter;
              y = rectPos[i] - sign * offset;
              anchor = "middle";
              vAnchor = sign > 0 ? "end" : "start";
            }
            const fo = ll.fillOpacity ? ` fill-opacity="${fmtF(ll.fillOpacity)}"` : "";
            // LabelList inherits the entry's presentation props, so a label
            // without its own class takes the bar's fill.
            const fill = ll.class ? "" : ` fill="${(s.cells && s.cells[i]) || s.color}"`;
            svg += `<text x="${fmtF(x)}" y="${fmtF(y)}" class="recharts-text recharts-label ${ll.class || ""}" text-anchor="${anchor}" font-size="${fmtF(ll.fontSize || 12)}"${fill}${fo}><tspan dy="${verticalAnchorDy(vAnchor)}">${ll.labels[i]}</tspan></text>`;
          }
          svg += `</g>`;
        }
      }
      svg += "</g>";
      state.tops.push(tops);
      state.points.rects.push(rects);
    }
    xs = cats;
  } else if (m.kind === "line") {
    xs = cats;
    state.tops = [];
    for (let si = 0; si < m.series.length; si++) {
      const s = m.series[si];
      // stepPoints of the update animation: x and y both interpolate from
      // the previous point picked by prevPointsDiffFactor.
      const sx = morphPoints(state.morph, si, cats.slice(), "xs");
      const top = morphPoints(state.morph, si, vals[si].map((v) => linearY(v - domainMin, domainMax - domainMin, plotY, plotH)), "tops");
      if (s.hidden) {
        state.tops.push(top);
        state.points.xs.push(sx);
        continue;
      }
      const d = gappedPath(s.curve, sx, top, s.gaps);
      // The Recharts line entrance: strokeDasharray sweeps the measured
      // curve length from 0 to totalLength.
      let dash = s.strokeDasharray ? ` stroke-dasharray="${s.strokeDasharray}"` : "";
      if (alpha < 1) {
        const total = pathLength(d);
        const pattern = s.strokeDasharray
          ? getStrokeDasharray(total * alpha, total, String(s.strokeDasharray).split(/[,\s]+/gim).map(num => parseFloat(num)))
          : generateSimpleStrokeDasharray(total, total * alpha);
        dash = ` stroke-dasharray="${pattern}"`;
      }
      svg +=
        `<g class="recharts-layer recharts-line">` +
        `<path class="recharts-curve recharts-line-curve" stroke="${s.stroke || s.color}" stroke-width="${s.strokeWidth || 1}" fill="none"${dash} d="${d}"/>`;
      // Dots and labels appear when the entrance and the update morph
      // finished, like Recharts' isAnimationFinished gate on renderDots
      // and LabelList.
      if (alpha >= 1 && !state.morph && s.dot) {
        svg += `<g class="recharts-layer recharts-line-dots">`;
        for (let i = 0; i < n; i++) {
          if (isGap(s, i) || (s.dot.shown && !s.dot.shown[i])) continue;
          if (s.dot.icon) {
            const size = s.dot.size || 24;
            svg += `<g transform="translate(${fmtF(sx[i] - size / 2)},${fmtF(top[i] - size / 2)})">${s.dot.icon}</g>`;
          } else {
            const fill = (s.dot.fills && s.dot.fills[i]) || s.dot.fill || "#fff";
            const stroke = (s.dot.fills && s.dot.fills[i]) || s.stroke || s.color;
            // A dot from the data fill is the demos' explicit Dot element,
            // which carries no strokeWidth, so the SVG default of one wins;
            // a plain dot inherits the line's strokeWidth like Recharts
            // spreading the line props into renderDots.
            const dotStrokeWidth = s.dot.fills ? 1 : s.strokeWidth || 1;
            svg += `<circle r="${fmtF(s.dot.r || 3)}" stroke="${stroke}" stroke-width="${fmtF(dotStrokeWidth)}" fill="${fill}" class="recharts-dot recharts-line-dot" cx="${fmtF(sx[i])}" cy="${fmtF(top[i])}"/>`;
          }
        }
        svg += `</g>`;
      }
      if (alpha >= 1 && !state.morph && s.labelList) {
        const ll = s.labelList;
        svg += `<g class="recharts-layer recharts-label-list">`;
        for (let i = 0; i < n; i++) {
          if (isGap(s, i)) continue;
          const fill = ll.class ? "" : ` fill="${s.stroke || s.color}"`;
          svg += `<text x="${fmtF(sx[i])}" y="${fmtF(top[i] - (ll.offset || 5))}" class="recharts-text recharts-label ${ll.class || ""}" text-anchor="middle" font-size="${fmtF(ll.fontSize || 12)}"${fill}><tspan>${ll.labels[i]}</tspan></text>`;
        }
        svg += `</g>`;
      }
      svg += `</g>`;
      state.tops.push(top);
      state.points.xs.push(sx);
    }
  } else {
    xs = cats;
    // Recharts' entrance animation reveals areas left to right through a
    // clipPath rect (AreaRevealShape). A numeric base line interpolates
    // during the update morph like stepBaseLine.
    const baseY = state.morph && state.morph.prev.base != null ? interpolate(state.morph.prev.base, plotBottom, state.morph.t) : plotBottom;
    const baseline = new Array(n).fill(baseY);
    let base = baseline;
    state.tops = [];
    for (let si = 0; si < m.series.length; si++) {
      const s = m.series[si];
      // stepPoints of the update animation: x and y both interpolate from
      // the previous point picked by prevPointsDiffFactor.
      const sx = morphPoints(state.morph, si, cats.slice(), "xs");
      const top = morphPoints(
        state.morph,
        si,
        m.stacked
          ? base.map((b, i) => b - ((vals[si][i] / (domainMax - domainMin)) * plotH || 0))
          : vals[si].map((v) => linearY(v - domainMin, domainMax - domainMin, plotY, plotH)),
        "tops"
      );
      if (s.hidden) {
        state.tops.push(top);
        state.points.xs.push(sx);
        continue;
      }
      const fill = (s.fill || "").replace("url(#", `url(#${state.uid}-`) || s.color;
      const fillOpacity = s.fillOpacity || 0.6;
      const areaD = m.stacked ? areaPathBetween(s.curve, sx, top, base) : gappedAreaPath(s.curve, sx, top, baseline, s.gaps);
      // HorizontalRect: the reveal spans the point range and reaches the
      // lowest painted y plus the stroke width.
      let clip = "";
      let clipOpen = "";
      if (alpha < 1) {
        const width = alpha * Math.abs(sx[0] - sx[n - 1]);
        const maxY = Math.max(...top, ...(m.stacked ? base : baseline));
        const id = `${state.uid}-reveal-${si}`;
        clip = `<defs><clipPath id="${id}"><rect x="${fmtF(sx[0] < sx[n - 1] ? sx[0] : sx[0] - width)}" y="0" width="${fmtF(width)}" height="${fmtF(Math.floor(maxY + 1))}"/></clipPath></defs>`;
        clipOpen = ` clip-path="url(#${id})"`;
      }
      svg +=
        clip +
        `<g class="recharts-layer recharts-area"${clipOpen}>` +
        `<path class="recharts-curve recharts-area-area" fill="${fill}" fill-opacity="${fillOpacity}" stroke="none" d="${areaD}"/>` +
        `<path class="recharts-curve recharts-area-curve" stroke="${s.stroke || s.color}" fill="none" stroke-width="1" d="${gappedPath(s.curve, sx, top, m.stacked ? null : s.gaps)}"/>` +
        `</g>`;
      state.tops.push(top);
      state.points.xs.push(sx);
      if (m.stacked) base = top;
    }
  }

  if (m.allowDataOverflow) svg += "</g>";

  // The x axis only renders when the chart declared a visible one.
  if (m.xAxisHeight) {
  const labels = vertical ? m.tickLabels : m.labels;
  const coords = vertical ? ticks.map(v => plotX + (v - domainMin) / (domainMax - domainMin || 1) * plotW) : xs;
  const widths = labels.map((l) => measureLabel(l, panel));
  const labelY = plotBottom + TICK_SIZE + (m.tickMargin || 0);
  svg += `<g class="recharts-layer recharts-cartesian-axis recharts-xAxis xAxis">`;
  if (m.xAxisLine) {
    svg += `<line orientation="bottom" class="recharts-cartesian-axis-line" stroke="#666" fill="none" x1="${fmtF(plotX)}" y1="${fmtF(plotBottom)}" x2="${fmtF(plotX + plotW)}" y2="${fmtF(plotBottom)}"/>`;
  }
  svg += `<g class="recharts-cartesian-axis-ticks">`;
  // getTickBoundaries: descending coordinates (reversed) swap the bounds.
  const [tickStart, tickEnd] = coords.length >= 2 && coords[1] < coords[0] ? [W, 0] : [0, W];
  for (const tk of preserveEndTicks(coords, widths, tickStart, tickEnd, m.minTickGap || 5)) {
    svg += `<g class="recharts-layer recharts-cartesian-axis-tick">`;
    if (m.xTickLine) {
      svg += `<line orientation="bottom" class="recharts-cartesian-axis-tick-line" stroke="#666" fill="none" x1="${fmtF(coords[tk.index])}" y1="${fmtF(plotBottom + TICK_SIZE)}" x2="${fmtF(coords[tk.index])}" y2="${fmtF(plotBottom)}"/>`;
    }
    svg += `<text orientation="bottom" height="${fmtF(m.xAxisHeight)}" x="${fmtF(tk.coord)}" y="${fmtF(labelY)}" stroke="none" fill="#666" class="recharts-text recharts-cartesian-axis-tick-value" text-anchor="middle"><tspan dy="0.71em">${escapeHTML(labels[tk.index])}</tspan></text></g>`;
  }
  svg += "</g></g>";
  }
  svg += "</svg>";

  swapSVG(panel, svg);

  state.points.tops = state.tops || [];
  state.geom = { W, H, plotX, plotY, plotW, plotH, plotBottom, band, xs, cats, n, vertical, reversed };
}

/* Pie sector path, the port of the Go SectorPath (degrees, 0 at three
 * o'clock, counterclockwise positive). */
/* useElementOffset and setLegendSize: the legend reports its rendered
 * bounding box, and appendOffsetOfLegend takes that height off the chart.
 * The model height is the fallback until the legend has been laid out. */
function legendSize(panel, m) {
  if (!m.legendHeight) return 0;
  const el = panel.querySelector(".recharts-legend-wrapper");
  if (el) {
    const h = el.getBoundingClientRect().height;
    if (h > 0) return h;
  }
  return m.legendHeight;
}

/* polarToCartesian of Recharts: degrees, zero at three o'clock, positive
 * counterclockwise. */
function polarToCartesian(cx, cy, radius, angle) {
  const rad = (angle * Math.PI) / 180;
  return { x: cx + Math.cos(rad) * radius, y: cy - Math.sin(rad) * radius };
}

/* getAngleOfPoint of Recharts' PolarUtils: the polar coordinates of a
 * point around the chart center. */
function angleOfPoint(x, y, cx, cy) {
  const radius = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
  if (radius <= 0) return { radius, angle: 0 };
  let angleInRadian = Math.acos((x - cx) / radius);
  if (y > cy) angleInRadian = 2 * Math.PI - angleInRadian;
  return { radius, angle: (angleInRadian * 180) / Math.PI };
}

/* calculateActiveTickIndex for an angle axis that spans a full circle:
 * the pointer belongs to the tick whose half intervals contain it. */
function activeAngleIndex(coordinate, ticks) {
  const len = ticks.length;
  if (len <= 1) return 0;
  const range = [90, -270];
  for (let i = 0; i < len; i++) {
    const before = i > 0 ? ticks[i - 1] : ticks[len - 1];
    const cur = ticks[i];
    const after = i >= len - 1 ? ticks[0] : ticks[i + 1];
    const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
    let sameDirectionCoord;
    if (sign(cur - before) !== sign(after - cur)) {
      const diffInterval = [];
      if (sign(after - cur) === sign(range[1] - range[0])) {
        sameDirectionCoord = after;
        const curInRange = cur + range[1] - range[0];
        diffInterval[0] = Math.min(curInRange, (curInRange + before) / 2);
        diffInterval[1] = Math.max(curInRange, (curInRange + before) / 2);
      } else {
        sameDirectionCoord = before;
        const afterInRange = after + range[1] - range[0];
        diffInterval[0] = Math.min(cur, (afterInRange + cur) / 2);
        diffInterval[1] = Math.max(cur, (afterInRange + cur) / 2);
      }
      const sameInterval = [Math.min(cur, (sameDirectionCoord + cur) / 2), Math.max(cur, (sameDirectionCoord + cur) / 2)];
      if ((coordinate > sameInterval[0] && coordinate <= sameInterval[1]) || (coordinate >= diffInterval[0] && coordinate <= diffInterval[1])) {
        return i;
      }
    } else {
      const minValue = Math.min(before, after);
      const maxValue = Math.max(before, after);
      if (coordinate > (minValue + cur) / 2 && coordinate <= (maxValue + cur) / 2) {
        return i;
      }
    }
  }
  return -1;
}

/* formatAngleOfSector plus the angle test of inRangeOfSector. */
function inAngleRangeOfSector(angle, startAngle, endAngle) {
  const min = Math.min(Math.floor(startAngle / 360), Math.floor(endAngle / 360));
  const start = startAngle - min * 360;
  const end = endAngle - min * 360;
  let formatAngle = angle;
  if (start <= end) {
    while (formatAngle > end) formatAngle -= 360;
    while (formatAngle < start) formatAngle += 360;
    return formatAngle >= start && formatAngle <= end;
  }
  while (formatAngle > start) formatAngle -= 360;
  while (formatAngle < end) formatAngle += 360;
  return formatAngle >= end && formatAngle <= start;
}

/* calculateActiveTickIndex for ticks that run in a single direction. */
function activeTickIndex(coordinate, ticks) {
  const len = ticks.length;
  if (len <= 1) return 0;
  for (let i = 0; i < len; i++) {
    if (
      (i === 0 && coordinate <= (ticks[i] + ticks[i + 1]) / 2) ||
      (i > 0 && i < len - 1 && coordinate > (ticks[i] + ticks[i - 1]) / 2 && coordinate <= (ticks[i] + ticks[i + 1]) / 2) ||
      (i === len - 1 && coordinate > (ticks[i] + ticks[i - 1]) / 2)
    ) {
      return i;
    }
  }
  return -1;
}

/* getPolygonPath of Recharts' PolarGrid. */
function polarPolygonPath(radius, cx, cy, angles) {
  let path = "";
  angles.forEach((angle, i) => {
    const p = polarToCartesian(cx, cy, radius, angle);
    path += (i ? "L " : "M ") + fmtF(p.x) + "," + fmtF(p.y);
  });
  return path + "Z";
}

/* PolarGrid: ConcentricCircle and ConcentricPolygon carry the radius twice
 * like Recharts does, PolarAngles runs the radial lines from the inner to
 * the outer radius. The stroke defaults to Recharts' "#ccc", the demos
 * that paint their rings through a class pass "none" instead. */
function polarGridSVG(polar, cx, cy, innerRadius, outerRadius, radii, angles) {
  const stroke = polar.stroke || "#ccc";
  const strokeWidth = polar.strokeWidth ? ` stroke-width="${fmtF(polar.strokeWidth)}"` : "";
  const cls = polar.gridClass ? " " + polar.gridClass : "";
  let svg = `<g class="recharts-polar-grid"><g class="recharts-polar-grid-concentric">`;
  for (const r of radii) {
    if (polar.gridType === "circle") {
      svg += `<circle class="recharts-polar-grid-concentric-circle${cls}" stroke="${stroke}" fill="none"${strokeWidth} cx="${fmtF(cx)}" cy="${fmtF(cy)}" radius="${fmtF(r)}" r="${fmtF(r)}"/>`;
    } else {
      svg += `<path class="recharts-polar-grid-concentric-polygon${cls}" stroke="${stroke}" fill="none"${strokeWidth} d="${polarPolygonPath(r, cx, cy, angles)}"/>`;
    }
  }
  svg += `</g>`;
  if (polar.radialLines) {
    svg += `<g class="recharts-polar-grid-angle">`;
    for (const a of angles) {
      const start = polarToCartesian(cx, cy, innerRadius, a);
      const end = polarToCartesian(cx, cy, outerRadius, a);
      svg += `<line stroke="${stroke}"${strokeWidth} x1="${fmtF(start.x)}" y1="${fmtF(start.y)}" x2="${fmtF(end.x)}" y2="${fmtF(end.y)}"/>`;
    }
    svg += `</g>`;
  }
  return svg + `</g>`;
}

/* The Label content of the demos: a text in the middle of the chart with
 * one tspan per line, each at its own offset off the center. */
function centerLabelSVG(cx, cy, label) {
  const baseline = label.dominantBaseline ? ` dominant-baseline="${label.dominantBaseline}"` : "";
  let svg = `<text x="${fmtF(cx)}" y="${fmtF(cy)}" text-anchor="middle"${baseline}>`;
  for (const span of label.spans || []) {
    const cls = span.class ? ` class="${span.class}"` : "";
    svg += `<tspan x="${fmtF(cx)}" y="${fmtF(cy + (span.offsetY || 0))}"${cls}>${span.text}</tspan>`;
  }
  return svg + `</text>`;
}

/* renderRadar draws a RadarChart: the polar grid, the angle axis labels and
 * one polygon per series. The geometry follows RadarChart's defaults, a
 * start angle of 90 running to -270 and an outer radius of 80%. */
function renderRadar(panel, m, state, alpha = 1) {
  const { W, H } = wrapperSize(panel);
  if (!W || !H) return;
  const legendHeight = legendSize(panel, m);
  const offsetW = Math.max(W - m.marginLeft - m.marginRight, 0);
  const offsetH = Math.max(H - m.marginTop - m.marginBottom - legendHeight, 0);
  const cx = m.marginLeft + offsetW / 2;
  const cy = m.marginTop + offsetH / 2;
  const maxRadius = Math.min(offsetW, offsetH) / 2;
  const outerRadius = maxRadius * 0.8;
  const n = m.series.length ? m.series[0].values.length : 0;
  if (!n) return;

  // The angle axis is a band scale from 90 to -270, one tick per row.
  const step = -360 / n;
  const angles = Array.from({ length: n }, (_, i) => 90 + step * i);
  const ticks = domainTicks(m, m.tickCount || 5);
  const domainMax = ticks[ticks.length - 1];
  const polar = m.polar || {};
  const radii = polar.polarRadius && polar.polarRadius.length ? polar.polarRadius : ticks.map((t) => (t / domainMax) * outerRadius);

  let svg = `<svg class="recharts-surface" width="${fmtF(W)}" height="${fmtF(H)}" viewBox="0 0 ${fmtF(W)} ${fmtF(H)}" style="width: 100%; height: 100%; display: block;">`;

  if (polar.hasGrid) {
    svg += polarGridSVG(polar, cx, cy, 0, outerRadius, radii, angles);
  }

  if (polar.hasAngleAxis) {
    // getTickLineCoord with the default tickSize of 8 and the outer
    // orientation, plus getTickTextAnchor and getTickTextVerticalAnchor.
    const eps = 1e-5;
    const COS_45 = Math.cos((45 * Math.PI) / 180);
    svg += `<g class="recharts-polar-angle-axis recharts-axis">`;
    // AxisLine: a polygon through the ticks at the outer radius, the
    // default axisLineType of "polygon".
    svg += `<path class="recharts-polygon recharts-polar-angle-axis-line" fill="none" d="${polarPolygonPath(outerRadius, cx, cy, angles)}"/>`;
    svg += `<g class="recharts-polar-angle-axis-ticks">`;
    for (let i = 0; i < n; i++) {
      const coord = angles[i];
      const p = polarToCartesian(cx, cy, outerRadius + 8, coord);
      const cos = Math.cos((-coord * Math.PI) / 180);
      const sin = Math.sin((-coord * Math.PI) / 180);
      const anchor = cos > eps ? "start" : cos < -eps ? "end" : "middle";
      const vAnchor = Math.abs(cos) <= COS_45 ? (sin > 0 ? "start" : "end") : "middle";
      // getTickLineCoord: from the axis out by the default tickSize of 8.
      const p1 = polarToCartesian(cx, cy, outerRadius, coord);
      svg += `<line class="recharts-polar-angle-axis-tick-line" fill="none" x1="${fmtF(p1.x)}" y1="${fmtF(p1.y)}" x2="${fmtF(p.x)}" y2="${fmtF(p.y)}"/>`;
      const custom = polar.ticks && polar.ticks[i];
      if (custom) {
        const y = p.y + (custom.offsetY || 0);
        const fs = custom.fontSize ? ` font-size="${fmtF(custom.fontSize)}"` : "";
        const fw = custom.fontWeight ? ` font-weight="${custom.fontWeight}"` : "";
        svg += `<text class="recharts-text recharts-polar-angle-axis-tick-value" x="${fmtF(p.x)}" y="${fmtF(y)}" text-anchor="${anchor}"${fs}${fw} fill="currentColor">`;
        for (const span of custom.spans) {
          const attrs =
            (span.resetX ? ` x="${fmtF(p.x)}"` : "") +
            (span.dy ? ` dy="${span.dy}"` : "") +
            (span.fontSize ? ` font-size="${fmtF(span.fontSize)}"` : "") +
            (span.class ? ` class="${span.class}"` : "");
          svg += `<tspan${attrs}>${span.text}</tspan>`;
        }
        svg += `</text>`;
      } else {
        svg += `<text class="recharts-text recharts-polar-angle-axis-tick-value" x="${fmtF(p.x)}" y="${fmtF(p.y)}" text-anchor="${anchor}" fill="#666"><tspan dy="${verticalAnchorDy(vAnchor)}">${m.labels[i]}</tspan></text>`;
      }
    }
    svg += `</g></g>`;
  }

  state.tops = [];
  state.points = { radar: [] };
  const morph = state.morph;
  for (let si = 0; si < m.series.length; si++) {
    const s = m.series[si];
    // interpolatePolarPoint: the points grow out of the center on mount and
    // interpolate from the previous points on an update.
    const prev = morph && morph.prev && morph.prev.radar ? morph.prev.radar[si] : null;
    const factor = prev ? prev.length / s.values.length : 0;
    const pts = s.values.map((v, i) => {
      const target = polarToCartesian(cx, cy, (v / domainMax) * outerRadius, angles[i]);
      if (morph) {
        const p = prev && prev[Math.floor(i * factor)];
        if (p) return { x: interpolate(p.x, target.x, morph.t), y: interpolate(p.y, target.y, morph.t) };
        return { x: interpolate(cx, target.x, morph.t), y: interpolate(cy, target.y, morph.t) };
      }
      if (alpha < 1) {
        return { x: interpolate(cx, target.x, alpha), y: interpolate(cy, target.y, alpha) };
      }
      return target;
    });
    const d = pts.map((p, i) => (i ? "L" : "M") + fmtF(p.x) + "," + fmtF(p.y)).join("") + "Z";
    // filterProps only forwards the props that are set, so an unset fill
    // opacity leaves the SVG default of 1 in place.
    const fillOpacity = s.fillOpacityPtr != null ? ` fill-opacity="${fmtF(s.fillOpacityPtr)}"` : "";
    const stroke = s.stroke ? ` stroke="${s.stroke}"` : "";
    const strokeWidth = s.strokeWidth ? ` stroke-width="${fmtF(s.strokeWidth)}"` : "";
    svg +=
      `<g class="recharts-layer recharts-radar">` +
      `<g class="recharts-radar-polygon">` +
      `<path class="recharts-polygon" fill="${s.fill || s.color}"${fillOpacity}${stroke}${strokeWidth} d="${d}"/>`;
    // StaticPolygon renders the dots together with the polygon, so they
    // travel with it during the animation.
    if (s.dot) {
      svg += `<g class="recharts-radar-dots">`;
      for (const p of pts) {
        const dotOpacity = s.dot.fillOpacity ? ` fill-opacity="${fmtF(s.dot.fillOpacity)}"` : "";
        svg += `<circle class="recharts-dot recharts-radar-dot" r="${fmtF(s.dot.r || 3)}" fill="${s.dot.fill || s.fill || s.color}"${dotOpacity}${stroke} cx="${fmtF(p.x)}" cy="${fmtF(p.y)}"/>`;
      }
      svg += `</g>`;
    }
    svg += `</g></g>`;
    state.tops.push(pts.map((p) => p.y));
    state.points.radar.push(pts);
  }

  svg += "</svg>";
  swapSVG(panel, svg);
  state.geom = { W, H, cx, cy, outerRadius, angles, n };
}

/* tickSpec and ticks of d3-array: the angle axis of a radial chart has no
 * tick count of its own, so its grid angles are d3's default ten. */
function d3TickSpec(start, stop, count) {
  const e10 = Math.sqrt(50);
  const e5 = Math.sqrt(10);
  const e2 = Math.sqrt(2);
  const step = (stop - start) / Math.max(0, count);
  const power = Math.floor(Math.log10(step));
  const error = step / Math.pow(10, power);
  const factor = error >= e10 ? 10 : error >= e5 ? 5 : error >= e2 ? 2 : 1;
  let i1, i2, inc;
  if (power < 0) {
    inc = Math.pow(10, -power) / factor;
    i1 = Math.round(start * inc);
    i2 = Math.round(stop * inc);
    if (i1 / inc < start) ++i1;
    if (i2 / inc > stop) --i2;
    inc = -inc;
  } else {
    inc = Math.pow(10, power) * factor;
    i1 = Math.round(start / inc);
    i2 = Math.round(stop / inc);
    if (i1 * inc < start) ++i1;
    if (i2 * inc > stop) --i2;
  }
  if (i2 < i1 && 0.5 <= count && count < 2) return d3TickSpec(start, stop, count * 2);
  return [i1, i2, inc];
}

function d3Ticks(start, stop, count) {
  if (!(count > 0)) return [];
  if (start === stop) return [start];
  const reverse = stop < start;
  const [i1, i2, inc] = reverse ? d3TickSpec(stop, start, count) : d3TickSpec(start, stop, count);
  if (!(i2 >= i1)) return [];
  const n = i2 - i1 + 1;
  const out = new Array(n);
  if (reverse) {
    if (inc < 0) for (let i = 0; i < n; ++i) out[i] = (i2 - i) / -inc;
    else for (let i = 0; i < n; ++i) out[i] = (i2 - i) * inc;
  } else {
    if (inc < 0) for (let i = 0; i < n; ++i) out[i] = (i1 + i) / -inc;
    else for (let i = 0; i < n; ++i) out[i] = (i1 + i) * inc;
  }
  return out;
}

/* getBarPosition of Recharts for the chart defaults, a bar gap of 4 and a
 * bar category gap of 10% of the band. The size is truncated to whole
 * pixels, which is Recharts' own ">>= 0". */
function barPosition(bandSize, len) {
  let realBarGap = 4;
  const offset = 0.1 * bandSize;
  if (bandSize - 2 * offset - (len - 1) * realBarGap <= 0) realBarGap = 0;
  let originalSize = (bandSize - 2 * offset - (len - 1) * realBarGap) / len;
  if (originalSize > 1) originalSize = Math.trunc(originalSize);
  return { offset, size: originalSize, gap: realBarGap };
}

/* truncateByDomain of Recharts: a stacked range is clamped into the number
 * axis domain on both ends. */
function truncateByDomain(value, domainMin, domainMax) {
  const minValue = Math.min(domainMin, domainMax);
  const maxValue = Math.max(domainMin, domainMax);
  const result = [value[0], value[1]];
  if (value[0] < minValue) result[0] = minValue;
  if (value[1] > maxValue) result[1] = maxValue;
  if (result[0] > maxValue) result[0] = maxValue;
  if (result[1] < minValue) result[1] = minValue;
  return result;
}

/* getTangentCircle of Recharts' Sector: the circle a rounded corner runs
 * on, with the two points it is tangent to. */
function tangentCircle({ cx, cy, radius, angle, sign, isExternal, cornerRadius, cornerIsExternal }) {
  const RADIAN = Math.PI / 180;
  const centerRadius = cornerRadius * (isExternal ? 1 : -1) + radius;
  const theta = Math.asin(cornerRadius / centerRadius) / RADIAN;
  const centerAngle = cornerIsExternal ? angle : angle + sign * theta;
  const center = polarToCartesian(cx, cy, centerRadius, centerAngle);
  const circleTangency = polarToCartesian(cx, cy, radius, centerAngle);
  const lineTangencyAngle = cornerIsExternal ? angle - sign * theta : angle;
  const lineTangency = polarToCartesian(cx, cy, centerRadius * Math.cos(theta * RADIAN), lineTangencyAngle);
  return { center, circleTangency, lineTangency, theta };
}

/* getSectorWithCorner of Recharts' Sector. */
function sectorWithCornerPath(cx, cy, innerR, outerR, cornerRadius, startAngle, endAngle) {
  const sign = endAngle - startAngle < 0 ? -1 : endAngle - startAngle > 0 ? 1 : 0;
  const { circleTangency: soct, lineTangency: solt, theta: sot } = tangentCircle({ cx, cy, radius: outerR, angle: startAngle, sign, cornerRadius });
  const { circleTangency: eoct, lineTangency: eolt, theta: eot } = tangentCircle({ cx, cy, radius: outerR, angle: endAngle, sign: -sign, cornerRadius });
  const outerArcAngle = Math.abs(startAngle - endAngle) - sot - eot;
  if (outerArcAngle < 0) {
    return sectorPath(cx, cy, innerR, outerR, startAngle, endAngle);
  }
  let path =
    `M ${fmtF(solt.x)},${fmtF(solt.y)} A${fmtF(cornerRadius)},${fmtF(cornerRadius)},0,0,${sign < 0 ? 1 : 0},${fmtF(soct.x)},${fmtF(soct.y)}` +
    ` A${fmtF(outerR)},${fmtF(outerR)},0,${outerArcAngle > 180 ? 1 : 0},${sign < 0 ? 1 : 0},${fmtF(eoct.x)},${fmtF(eoct.y)}` +
    ` A${fmtF(cornerRadius)},${fmtF(cornerRadius)},0,0,${sign < 0 ? 1 : 0},${fmtF(eolt.x)},${fmtF(eolt.y)}`;
  if (innerR > 0) {
    const { circleTangency: sict, lineTangency: silt, theta: sit } = tangentCircle({ cx, cy, radius: innerR, angle: startAngle, sign, isExternal: true, cornerRadius });
    const { circleTangency: eict, lineTangency: eilt, theta: eit } = tangentCircle({ cx, cy, radius: innerR, angle: endAngle, sign: -sign, isExternal: true, cornerRadius });
    const innerArcAngle = Math.abs(startAngle - endAngle) - sit - eit;
    if (innerArcAngle < 0 && cornerRadius === 0) {
      return `${path}L${fmtF(cx)},${fmtF(cy)}Z`;
    }
    path +=
      `L${fmtF(eilt.x)},${fmtF(eilt.y)} A${fmtF(cornerRadius)},${fmtF(cornerRadius)},0,0,${sign < 0 ? 1 : 0},${fmtF(eict.x)},${fmtF(eict.y)}` +
      ` A${fmtF(innerR)},${fmtF(innerR)},0,${innerArcAngle > 180 ? 1 : 0},${sign > 0 ? 1 : 0},${fmtF(sict.x)},${fmtF(sict.y)}` +
      ` A${fmtF(cornerRadius)},${fmtF(cornerRadius)},0,0,${sign < 0 ? 1 : 0},${fmtF(silt.x)},${fmtF(silt.y)}Z`;
  } else {
    path += `L${fmtF(cx)},${fmtF(cy)}Z`;
  }
  return path;
}

/* Sector of Recharts: a corner radius bends the ends, and it is capped at
 * half the ring width. */
function sector(cx, cy, innerR, outerR, startAngle, endAngle, cornerRadius) {
  if (outerR < innerR || startAngle === endAngle) return "";
  const deltaRadius = outerR - innerR;
  const cr = cornerRadius || 0;
  if (cr > 0 && Math.abs(startAngle - endAngle) < 360) {
    return sectorWithCornerPath(cx, cy, innerR, outerR, Math.min(cr, deltaRadius / 2), startAngle, endAngle);
  }
  return sectorPath(cx, cy, innerR, outerR, startAngle, endAngle);
}

/* getSectorPath of Recharts' Sector. */
function sectorPath(cx, cy, innerR, outerR, startAngle, endAngle) {
  // getDeltaAngle stops just short of a full turn, so a sector that goes
  // all the way around still has two distinct arc ends and paints.
  const sign = endAngle - startAngle < 0 ? -1 : 1;
  const angle = Math.min(Math.abs(endAngle - startAngle), 359.999) * sign;
  const tempEndAngle = startAngle + angle;
  const outerStart = polarToCartesian(cx, cy, outerR, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerR, tempEndAngle);
  const large = Math.abs(angle) > 180 ? 1 : 0;
  let path =
    `M ${fmtF(outerStart.x)},${fmtF(outerStart.y)} A ${fmtF(outerR)},${fmtF(outerR)},0,${large},` +
    `${startAngle > tempEndAngle ? 1 : 0},${fmtF(outerEnd.x)},${fmtF(outerEnd.y)}`;
  if (innerR > 0) {
    const innerStart = polarToCartesian(cx, cy, innerR, startAngle);
    const innerEnd = polarToCartesian(cx, cy, innerR, tempEndAngle);
    path +=
      `L ${fmtF(innerEnd.x)},${fmtF(innerEnd.y)} A ${fmtF(innerR)},${fmtF(innerR)},0,${large},` +
      `${startAngle <= tempEndAngle ? 1 : 0},${fmtF(innerStart.x)},${fmtF(innerStart.y)} Z`;
  } else {
    path += `L ${fmtF(cx)},${fmtF(cy)} Z`;
  }
  return path;
}

/* getTextAnchor of Pie's labels. */
function pieTextAnchor(x, cx) {
  if (x > cx) return "start";
  if (x < cx) return "end";
  return "middle";
}

const PIE_LABEL_OFFSET = 20;

function renderPie(panel, m, state, alpha = 1) {
  const { W, H } = wrapperSize(panel);
  if (!W || !H) return;
  // The Pie defaults: centered in the offset box, 80% of its radius. The
  // legend adds to the bottom offset, so it shrinks the pie instead of
  // covering it.
  const margin = 5;
  const offsetW = Math.max(W - 2 * margin, 0);
  const offsetH = Math.max(H - 2 * margin - legendSize(panel, m), 0);
  const cx = margin + offsetW / 2;
  const cy = margin + offsetH / 2;
  const maxR = Math.min(offsetW, offsetH) / 2;

  let svg = `<svg class="recharts-surface" width="${fmtF(W)}" height="${fmtF(H)}" viewBox="0 0 ${fmtF(W)} ${fmtF(H)}" style="width: 100%; height: 100%; display: block;">`;
  state.points = { sectors: [] };

  (m.pies || []).forEach((pie, pi) => {
    const outerR = pie.outerRadius || maxR * 0.8;
    const innerR = pie.innerRadius || 0;
    const total = pie.values.reduce((a, b) => a + b, 0);
    const stroke = pie.stroke === "0" ? "" : ` stroke="${pie.stroke || "#fff"}"`;
    const strokeWidth = pie.strokeWidth ? ` stroke-width="${fmtF(pie.strokeWidth)}"` : "";
    const sectors = [];
    // The Pie animation: every sector interpolates its own angle and they
    // chain. On mount it starts at zero, on an update it starts at the
    // previous sector's angle.
    const morph = state.morph;
    const prevSectors = morph && morph.prev && morph.prev.sectors ? morph.prev.sectors[pi] : null;
    let angle = 0;
    for (let i = 0; i < pie.values.length; i++) {
      const target = (pie.values[i] / total) * 360 * alpha;
      let sweep = target;
      if (prevSectors && prevSectors[i]) {
        sweep = interpolate(prevSectors[i].end - prevSectors[i].start, target, morph.t);
      }
      sectors.push({ start: angle, end: angle + sweep, mid: angle + sweep / 2 });
      angle += sweep;
    }

    svg += `<g class="recharts-layer recharts-pie">`;
    for (let i = 0; i < sectors.length; i++) {
      const sc = sectors[i];
      const fill = pie.colors[i];
      const active = pie.activeIndex != null && pie.activeIndex === i && pie.activeShape && pie.activeShape.length;
      const shapes = active
        ? pie.activeShape.map((sp) => ({ inner: sp.InnerRadius ? outerR + sp.InnerRadius : innerR, outer: outerR + (sp.OuterRadius || 0) }))
        : [{ inner: innerR, outer: outerR }];
      svg += `<g class="recharts-layer recharts-pie-sector">`;
      for (const sh of shapes) {
        svg += `<path class="recharts-sector"${stroke}${strokeWidth} fill="${fill}" data-templ-chart-pie="${pi}" data-templ-chart-sector="${i}" d="${sectorPath(cx, cy, sh.inner, sh.outer, sc.start, sc.end)}"/>`;
      }
      svg += `</g>`;
    }

    // PieLabels: the label sits offsetRadius past the sector, the line
    // runs from the sector edge to it.
    if (alpha >= 1 && pie.label) {
      svg += `<g class="recharts-layer recharts-pie-labels">`;
      for (let i = 0; i < sectors.length; i++) {
        const mid = sectors[i].mid;
        const endPoint = polarToCartesian(cx, cy, outerR + PIE_LABEL_OFFSET, mid);
        const fill = pie.label.fill || pie.colors[i];
        if (pie.labelLine) {
          const startPoint = polarToCartesian(cx, cy, outerR, mid);
          svg += `<path class="recharts-curve recharts-pie-label-line" stroke="${pie.colors[i]}" fill="none" d="M${fmtF(startPoint.x)},${fmtF(startPoint.y)}L${fmtF(endPoint.x)},${fmtF(endPoint.y)}"/>`;
        }
        svg += `<text class="recharts-text recharts-pie-label-text" x="${fmtF(endPoint.x)}" y="${fmtF(endPoint.y)}" fill="${fill}" text-anchor="${pieTextAnchor(endPoint.x, cx)}" alignment-baseline="middle">${fmtF(pie.values[i])}</text>`;
      }
      svg += `</g>`;
    }

    // A LabelList on a Pie is a polar label: it sits at the middle radius
    // of its sector.
    if (alpha >= 1 && pie.labelList) {
      const ll = pie.labelList;
      svg += `<g class="recharts-layer recharts-label-list">`;
      for (let i = 0; i < sectors.length; i++) {
        const r = (innerR + outerR) / 2;
        const pt = polarToCartesian(cx, cy, r, sectors[i].mid);
        svg += `<text class="recharts-text recharts-label ${ll.class || ""}" x="${fmtF(pt.x)}" y="${fmtF(pt.y)}" text-anchor="middle" font-size="${fmtF(ll.fontSize || 12)}"><tspan dy="0.355em">${ll.labels[i]}</tspan></text>`;
      }
      svg += `</g>`;
    }

    if (pie.center) {
      svg += centerLabelSVG(cx, cy, pie.center);
    }
    svg += "</g>";
    state.points.sectors.push(sectors);
  });

  svg += "</svg>";
  swapSVG(panel, svg);
  state.geom = { W, H };
}

/* renderRadialLabel of Recharts' Label: an insideStart label runs along an
 * arc through the middle of its own sector. */
function radialLabelSVG(id, text, ll, fill, cx, cy, sc) {
  const radius = (sc.inner + sc.outer) / 2;
  // getDeltaAngle, then the insideStart branch with the default offset of 5.
  const delta = (sc.end - sc.start < 0 ? -1 : 1) * Math.min(Math.abs(sc.end - sc.start), 360);
  const sign = delta >= 0 ? 1 : -1;
  const labelAngle = sc.start + sign * (ll.offset || 5);
  // clockWise is false on a radial bar's view box, and a positive sweep
  // flips it.
  const direction = delta <= 0 ? false : true;
  const startPoint = polarToCartesian(cx, cy, radius, labelAngle);
  const endPoint = polarToCartesian(cx, cy, radius, labelAngle + (direction ? 1 : -1) * 359);
  const path = `M${fmtF(startPoint.x)},${fmtF(startPoint.y)} A${fmtF(radius)},${fmtF(radius)},0,1,${direction ? 0 : 1}, ${fmtF(endPoint.x)},${fmtF(endPoint.y)}`;
  const fontSize = ll.fontSize ? ` font-size="${fmtF(ll.fontSize)}"` : "";
  return (
    `<text fill="${fill}"${fontSize} dominant-baseline="central" class="recharts-radial-bar-label${ll.class ? " " + ll.class : ""}">` +
    `<defs><path id="${id}" d="${path}"/></defs><textPath xlink:href="#${id}">${text}</textPath></text>`
  );
}

/* renderRadial draws a RadialBarChart: the radius axis is a band scale over
 * the rings, the angle axis a linear scale over the values. */
function renderRadial(panel, m, state, alpha = 1) {
  const { W, H } = wrapperSize(panel);
  if (!W || !H) return;
  const legendHeight = legendSize(panel, m);
  const offsetW = Math.max(W - m.marginLeft - m.marginRight, 0);
  const offsetH = Math.max(H - m.marginTop - m.marginBottom - legendHeight, 0);
  const cx = m.marginLeft + offsetW / 2;
  const cy = m.marginTop + offsetH / 2;
  // getMaxRadius, then the RadialBarChart defaults: no inner radius and an
  // outer radius of 80%.
  const maxRadius = Math.min(offsetW, offsetH) / 2;
  const rad = m.radial || {};
  const innerRadius = rad.innerRadius || 0;
  const outerRadius = rad.outerRadius || maxRadius * 0.8;
  const startAngle = rad.startAngle || 0;
  const endAngle = rad.endAngle;
  const n = m.series.length ? m.series[0].values.length : 0;
  if (!n) return;

  // The angle axis is a number axis with the [0, 'auto'] default domain, so it
  // spans zero to the tallest stack, like getDomainOfStackGroups. Chaining the
  // totals in the same order as the ranges below keeps every range inside it.
  let domainMin = 0;
  let domainMax = 0;
  for (let i = 0; i < n; i++) {
    const stackTops = {};
    for (const s of m.series) {
      const v = s.values[i];
      let top = v;
      if (s.stackId) {
        top = (stackTops[s.stackId] || 0) + v;
        stackTops[s.stackId] = top;
      }
      if (top > domainMax) domainMax = top;
      if (top < domainMin) domainMin = top;
    }
  }
  const span = domainMax - domainMin || 1;
  const angleOf = (v) => startAngle + ((v - domainMin) / span) * (endAngle - startAngle);

  // The radius axis is a band scale, one band per row, and getBarPosition
  // places the bars inside it. Bars of one stack share their position.
  const bandSize = (outerRadius - innerRadius) / n;
  const groupKeys = [];
  const groupOf = m.series.map((s, si) => {
    const key = s.stackId ? "stack:" + s.stackId : "bar:" + si;
    let gi = groupKeys.indexOf(key);
    if (gi < 0) {
      gi = groupKeys.length;
      groupKeys.push(key);
    }
    return gi;
  });
  const pos = barPosition(bandSize, groupKeys.length);

  // A stack chains its ranges and truncateByDomain clamps each one into
  // the angle domain, so a stacked bar never runs past the chart's end
  // angle. An unstacked bar starts at the base value of the number axis,
  // zero.
  const totals = {};
  const ranges = m.series.map((s) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const v = s.values[i];
      if (s.stackId) {
        const key = s.stackId + "|" + i;
        const base = totals[key] || 0;
        out.push(truncateByDomain([base, base + v], domainMin, domainMax));
        totals[key] = base + v;
      } else {
        out.push([0, v]);
      }
    }
    return out;
  });

  let svg = `<svg class="recharts-surface" width="${fmtF(W)}" height="${fmtF(H)}" viewBox="0 0 ${fmtF(W)} ${fmtF(H)}" style="width: 100%; height: 100%; display: block;">`;

  const polar = m.polar || {};
  if (polar.hasGrid) {
    // getTicksOfAxis for the grid: a band scale puts its ticks in the
    // middle of the band, the angle axis has no tick count of its own.
    const radii = polar.polarRadius && polar.polarRadius.length ? polar.polarRadius : Array.from({ length: n }, (_, i) => innerRadius + i * bandSize + bandSize / 2);
    const angles = d3Ticks(domainMin, domainMax, 10).map(angleOf);
    svg += polarGridSVG(polar, cx, cy, innerRadius, outerRadius, radii, angles);
  }

  const sectors = [];
  m.series.forEach((s, si) => {
    const barOffset = pos.offset + (pos.size + pos.gap) * groupOf[si];
    let background = "";
    let shapes = "";
    let labels = "";
    const bar = [];
    for (let i = 0; i < n; i++) {
      const inner = innerRadius + i * bandSize + barOffset;
      const outer = inner + pos.size;
      const from = angleOf(ranges[si][i][0]);
      const to = angleOf(ranges[si][i][1]);
      // The mount animation interpolates the end angle out of the start
      // angle, so a sector opens up.
      const end = alpha < 1 ? from + (to - from) * alpha : to;
      if (s.background) {
        background +=
          `<g class="recharts-layer recharts-shape">` +
          `<path class="recharts-sector recharts-radial-bar-background-sector" fill="#eee" d="${sector(cx, cy, inner, outer, startAngle, endAngle, s.cornerRadius)}"/>` +
          `</g>`;
      }
      // The entry's own fill wins over the bar's, like Recharts spreading
      // the data row over the sector props.
      const fill = (s.cells && s.cells[i]) || s.fill || s.color;
      shapes +=
        `<g class="recharts-layer recharts-shape">` +
        `<path class="recharts-sector recharts-radial-bar-sector" fill="${fill}" d="${sector(cx, cy, inner, outer, from, end, s.cornerRadius)}"/>` +
        `</g>`;
      bar.push({ inner, outer, start: from, end });
      // The label list only shows once the animation is done, Recharts'
      // showLabels={!isAnimating}.
      if (s.labelList && alpha >= 1) {
        labels += radialLabelSVG(`${state.uid}-${si}-${i}`, s.labelList.labels[i], s.labelList, fill, cx, cy, { inner, outer, start: from, end });
      }
    }
    sectors.push(bar);
    svg +=
      `<g class="recharts-layer recharts-area${s.class ? " " + s.class : ""}">` +
      (s.background ? `<g class="recharts-layer recharts-radial-bar-background">${background}</g>` : "") +
      `<g class="recharts-layer recharts-radial-bar-sectors">${shapes}${labels}</g>` +
      `</g>`;
  });

  if (rad.center) {
    svg += centerLabelSVG(cx, cy, rad.center);
  }

  svg += "</svg>";
  swapSVG(panel, svg);
  // The tooltip picks its row by the radius, so it needs the band centers.
  const tickCoords = Array.from({ length: n }, (_, i) => innerRadius + i * bandSize + bandSize / 2);
  state.geom = { W, H, cx, cy, innerRadius, outerRadius, startAngle, endAngle, tickCoords, sectors };
}

/* ---------------------------------------------------------------- */
/* Tooltip + cursor                                                 */
/* ---------------------------------------------------------------- */

function tooltipWrapper(panel) {
  let wrapper = panel.querySelector(":scope > .recharts-tooltip-wrapper");
  if (!wrapper) {
    wrapper = document.createElement("div");
    wrapper.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    wrapper.setAttribute("tabindex", "-1");
    wrapper.className = "recharts-tooltip-wrapper";
    wrapper.style.cssText = "visibility:hidden;pointer-events:none;position:absolute;top:0;left:0;z-index:30;transition:transform 400ms ease";
    panel.prepend(wrapper);
  }
  return wrapper;
}

function indicatorHTML(indicator, color, nestLabel) {
  let cls = "shrink-0 rounded-[2px] border-(--color-border) bg-(--color-bg)";
  if (indicator === "line") cls += " w-1";
  else if (indicator === "dashed") cls += ` w-0 border-[1.5px] border-dashed bg-transparent${nestLabel ? " my-0.5" : ""}`;
  else cls += " h-2.5 w-2.5";
  return `<div class="${cls}" style="--color-bg:${color};--color-border:${color}"></div>`;
}

function tooltipHTML(m, i, pieIndex = 0) {
  const t = m.tooltip || {};
  // labelKey resolves the label through the config; a pie falls back to
  // the config label of its own data key, like getPayloadConfigFromPayload
  // reading item.dataKey.
  const pie = m.kind === "pie" ? m.pies[pieIndex] : null;
  const payloadCount = pie ? 1 : m.series.filter(s => !isGap(s, i) && !s.hidden).length;
  if (!payloadCount) return "";
  const label = pie ? pie.seriesLabel || t.label : t.label || (m.tooltipLabels && m.tooltipLabels[i]) || m.labels[i];
  // Like ChartTooltipContent: a single non-dot payload nests the label
  // inside the row, so the line indicator spans the full row height. A pie
  // always carries a single payload item.
  const nestLabel = (payloadCount === 1) && t.indicator && t.indicator !== "dot";
  const labelCls = `font-medium${t.labelClass ? " " + t.labelClass : ""}`;
  let html = `<div class="${TOOLTIP_CLASS}${t.width ? " " + t.width : ""}">`;
  if (!t.hideLabel && !nestLabel) {
    html += `<div class="${labelCls}">${label}</div>`;
  }
  html += `<div class="grid gap-1.5">`;
  if (pie) {
    const color = t.color || pie.colors[i];
    const rowCls =
      "flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground" +
      (t.indicator !== "line" && t.indicator !== "dashed" ? " items-center" : "");
    const nested = nestLabel && !t.hideLabel ? `<div class="${labelCls}">${label}</div>` : "";
    html +=
      `<div class="${rowCls}">` +
      (t.hideIndicator ? "" : indicatorHTML(t.indicator, color, nestLabel)) +
      `<div class="flex flex-1 justify-between leading-none ${nestLabel ? "items-end" : "items-center"}">` +
      `<div class="grid gap-1.5">${nested}<span class="text-muted-foreground">${(pie.tooltipNames && pie.tooltipNames[i]) || pie.labels[i]}</span></div>` +
      `<span class="font-mono font-medium text-foreground tabular-nums">${pie.values[i].toLocaleString("en-US")}</span>` +
      `</div></div></div></div>`;
    return html;
  }
  m.series.forEach((s, si) => {
    if (isGap(s, i) || s.hidden) return;
    const rowCls =
      "flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground" +
      (t.indicator !== "line" && t.indicator !== "dashed" ? " items-center" : "");
    // The formatter markup replaces the row's default indicator, name and
    // value, like ChartTooltipContent calling the formatter render prop.
    if (t.rows && t.rows[si]) {
      html += `<div class="${rowCls}">${t.rows[si][i]}</div>`;
      return;
    }
    const nested = nestLabel && !t.hideLabel ? `<div class="${labelCls}">${label}</div>` : "";
    // ChartTooltipContent's indicatorColor: the color prop wins, then the
    // row's own fill, then the series color, so per row colored bars keep
    // their swatch.
    const indicatorColor = t.color || (s.cells && s.cells[i]) || s.color;
    // getPayloadConfigFromPayload: a name key that the rows answer names
    // every row on its own, otherwise the series carries the name.
    const name = (s.tooltipNames && s.tooltipNames[i]) || s.label;
    html +=
      `<div class="${rowCls}">` +
      (s.icon || (t.hideIndicator ? "" : indicatorHTML(t.indicator, indicatorColor, nestLabel))) +
      `<div class="flex flex-1 justify-between leading-none ${nestLabel ? "items-end" : "items-center"}">` +
      `<div class="grid gap-1.5">${nested}<span class="text-muted-foreground">${name}</span></div>` +
      `<span class="font-mono font-medium text-foreground tabular-nums">${s.values[i].toLocaleString("en-US")}</span>` +
      `</div></div>`;
  });
  html += "</div></div>";
  return html;
}

function showCursor(panel, m, state, i) {
  const svg = panel.querySelector("svg.recharts-surface");
  if (!svg || m.cursor === false) return;
  let cursor = svg.querySelector(".recharts-tooltip-cursor");
  const g = state.geom;
  // Recharts draws the cursor between the grid and the series, so bars
  // and areas render on top of the hover band.
  const seriesLayer = svg.querySelector(".recharts-bar, .recharts-area, .recharts-line, .recharts-radar");
  if (m.kind === "radial") {
    // getRadialCursorPoints: the cursor is a sector of zero width, an arc
    // at the radius the pointer sits on.
    const d = sector(g.cx, g.cy, state.cursorRadius, state.cursorRadius, g.startAngle, g.endAngle, 0);
    if (!cursor) {
      seriesLayer.insertAdjacentHTML("beforebegin", `<g class="recharts-layer"><path class="recharts-sector recharts-tooltip-cursor" stroke="#ccc" fill="none" d="${d}"/></g>`);
    } else {
      cursor.setAttribute("d", d);
    }
    return;
  }
  if (m.kind === "radar") {
    const end = polarToCartesian(g.cx, g.cy, g.outerRadius, g.angles[i]);
    const d = `M${fmtF(g.cx)},${fmtF(g.cy)}L${fmtF(end.x)},${fmtF(end.y)}`;
    if (!cursor) {
      seriesLayer.insertAdjacentHTML("beforebegin", `<g class="recharts-layer"><path class="recharts-curve recharts-tooltip-cursor" stroke="#ccc" fill="none" d="${d}"/></g>`);
    } else {
      cursor.setAttribute("d", d);
    }
    return;
  }
  if (m.kind === "bar") {
    const d = g.vertical
      ? `M ${fmtF(g.plotX)},${fmtF(g.plotY + i * g.band)} h ${fmtF(g.plotW)} v ${fmtF(g.band)} h ${fmtF(-g.plotW)} Z`
      : `M ${fmtF(g.plotX + (g.reversed ? g.n - 1 - i : i) * g.band)},${fmtF(g.plotY)} h ${fmtF(g.band)} v ${fmtF(g.plotH)} h ${fmtF(-g.band)} Z`;
    if (!cursor) {
      seriesLayer.insertAdjacentHTML(
        "beforebegin",
        `<g class="recharts-layer"><path class="recharts-rectangle recharts-tooltip-cursor" fill="#ccc" d="${d}"/></g>`
      );
    } else {
      cursor.setAttribute("d", d);
    }
  } else {
    const x = g.xs[i];
    const d = `M${fmtF(x)},${fmtF(g.plotY)}L${fmtF(x)},${fmtF(g.plotBottom)}`;
    if (!cursor) {
      seriesLayer.insertAdjacentHTML(
        "beforebegin",
        `<g class="recharts-layer"><path class="recharts-curve recharts-tooltip-cursor" stroke="#ccc" fill="none" stroke-width="1" d="${d}"/></g>`
      );
    } else {
      cursor.setAttribute("d", d);
    }
  }
}

function hideCursor(panel) {
  const cursor = panel.querySelector(".recharts-tooltip-cursor");
  if (cursor) cursor.parentElement.remove();
  hideActiveDots(panel);
}

// showActiveDots is Recharts' Area/Line activeDot: a dot per series on the
// active data point while the tooltip is up.
function showActiveDots(panel, m, state, i) {
  const svg = panel.querySelector("svg.recharts-surface");
  if (!svg || (m.kind !== "area" && m.kind !== "line" && m.kind !== "radar") || !state.tops) return;
  let layer = svg.querySelector(".recharts-active-dots");
  if (!layer) {
    svg.insertAdjacentHTML("beforeend", `<g class="recharts-layer recharts-active-dots"></g>`);
    layer = svg.querySelector(".recharts-active-dots");
  }
  let html = "";
  for (let s = 0; s < m.series.length; s++) {
    // renderActivePoint's defaults: r 4, white stroke of 2, filled with the
    // item's main color. getLegendItemColor prefers the stroke over the fill.
    const series = m.series[s];
    if (isGap(series, i) || series.hidden) continue;
    const r = series.activeDotR || 4;
    const mainColor = series.stroke && series.stroke !== "none" ? series.stroke : series.fill || series.color || "none";
    // A radar point carries its own x, the cartesian charts share the
    // category positions.
    const point = m.kind === "radar" ? state.points.radar[s][i] : { x: state.geom.xs[i], y: state.tops[s][i] };
    html += `<circle class="recharts-dot" r="${fmtF(r)}" stroke="#fff" stroke-width="2" fill="${mainColor}" cx="${fmtF(point.x)}" cy="${fmtF(point.y)}"/>`;
  }
  layer.innerHTML = html;
}

function hideActiveDots(panel) {
  const layer = panel.querySelector(".recharts-active-dots");
  if (layer) layer.remove();
}

/* ---------------------------------------------------------------- */
/* Wiring                                                           */
/* ---------------------------------------------------------------- */

const OFFSET = 10;

/* getTooltipTranslateXY: the tooltip sits after the coordinate, and flips
 * before it once it would leave the view box, clamped to the view box. */
function tooltipTranslate(coordinate, tooltipDimension, viewBoxKey, viewBoxDimension) {
  const negative = coordinate - tooltipDimension - (OFFSET > 0 ? OFFSET : 0);
  const positive = coordinate + OFFSET;
  const tooltipBoundary = positive + tooltipDimension;
  const viewBoxBoundary = viewBoxKey + viewBoxDimension;
  if (tooltipBoundary > viewBoxBoundary) {
    return Math.max(negative, viewBoxKey);
  }
  return Math.max(positive, viewBoxKey);
}

function initPanel(script) {
  const panel = script.parentElement;
  const container = panel.closest('[data-slot="chart"]');
  const m = JSON.parse(script.textContent);
  const state = { uid: "templ-chart-" + uid++ };

  const render = (alpha = 1) => {
    if (m.kind === "pie") renderPie(panel, m, state, alpha);
    else if (m.kind === "radar") renderRadar(panel, m, state, alpha);
    else if (m.kind === "radial") renderRadial(panel, m, state, alpha);
    else renderCartesian(panel, m, state, alpha);
    // The points this panel drew are what the next visible panel morphs
    // from, Recharts' previousPointsRef.
    if (state.points) container._templActivePoints = state.points;
    // Recharts renders the cursor and the active dots from the tooltip
    // state on every pass, so a hover keeps its overlays through the
    // entrance animation even though each frame rebuilds the surface.
    if (state.activeIndex != null) {
      showCursor(panel, m, state, state.activeIndex);
      showActiveDots(panel, m, state, state.activeIndex);
    }
    // The default tooltip waits for the first real layout of a panel that
    // mounted hidden.
    if (state.onFirstRender && state.geom) {
      const f = state.onFirstRender;
      state.onFirstRender = null;
      f();
    }
  };

  // On mount the entrance animation plays. When a hidden panel becomes
  // visible (range/series/month switches) Recharts morphs from the old
  // to the new values instead, so we interpolate from the previously
  // visible panel's model when the shapes line up. Plain resizes
  // re-render without animating.
  const enter = () => {
    const prev = container._templActive;
    const prevPoints = container._templActivePoints;
    container._templActive = m;
    const sameShape =
      m.kind === "pie"
        ? prev && prev.pies && m.pies && prev.pies.length === m.pies.length
        : prev && prev.series && m.series && prev.series.length === m.series.length;
    if (prev && prev !== m && prevPoints && prev.kind === m.kind && sameShape) {
      morphChart(panel, m, state, render, prevPoints);
    } else {
      animateChart(panel, m, state, render);
    }
  };
  const box = responsiveContainerOf(panel);
  if (box.clientWidth) {
    state.mounted = true;
    enter();
  }
  const ro = new ResizeObserver(() => {
    const w = box.clientWidth;
    if (!w) {
      state.mounted = false;
      return;
    }
    if (!state.mounted) {
      state.mounted = true;
      enter();
    } else if (!state.geom || w !== state.geom.W) {
      // Real container resizes re-render statically. state.geom.W is
      // updated on every animation frame, so a late observer callback
      // never stomps into a running animation.
      render(1);
    }
  });
  ro.observe(box);

  // A re-render with new props: the chart takes the next model and morphs
  // from what it shows, like Recharts animates a changed dataKey.
  panel._templChartUpdate = (next) => {
    const prevPoints = state.points;
    Object.keys(m).forEach((k) => delete m[k]);
    Object.assign(m, next);
    container._templActive = m;
    if (!state.mounted) return;
    if (prevPoints) morphChart(panel, m, state, render, prevPoints);
    else render(1);
  };

  // Without a declared Tooltip child Recharts renders no tooltip, no
  // active dots and no cursor, so none of the hover wiring applies.
  if (!m.hasTooltip) return;

  const wrapper = tooltipWrapper(panel);

  // TooltipBoundingBox: Escape dismisses the tooltip box at its current
  // coordinate; the cursor and the active dots stay up, and the box comes
  // back as soon as the coordinate changes.
  state.dismissed = false;
  state.dismissedAt = { x: 0, y: 0 };
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    state.dismissed = true;
    state.dismissedAt = state.tooltipCoord || { x: 0, y: 0 };
    wrapper.style.visibility = "hidden";
  });

  // Like Recharts' inRange: the tooltip only activates while the pointer
  // is inside the plot rectangle, not over the axis labels below.
  const activeIndexAt = (chartX, chartY) => {
    const g = state.geom;
    if (!g) return -1;
    if (m.kind === "radar") {
      // inRangeOfSector: only inside the outer radius, then the angle
      // decides which tick is active.
      const p = angleOfPoint(chartX, chartY, g.cx, g.cy);
      if (p.radius > g.outerRadius) return -1;
      // The angles run from 90 downwards, the point angle from 0 to 360.
      const angle = p.angle > 90 ? p.angle - 360 : p.angle;
      return activeAngleIndex(angle, g.angles);
    }
    if (m.kind === "radial") {
      // inRangeOfSector, then calculateTooltipPos: in a radial layout the
      // radius picks the row.
      const p = angleOfPoint(chartX, chartY, g.cx, g.cy);
      if (p.radius < g.innerRadius || p.radius > g.outerRadius || p.radius === 0) return -1;
      if (!inAngleRangeOfSector(p.angle, g.startAngle, g.endAngle)) return -1;
      state.cursorRadius = p.radius;
      return activeTickIndex(p.radius, g.tickCoords);
    }
    if (chartX < g.plotX || chartX > g.plotX + g.plotW) return -1;
    if (chartY < g.plotY || chartY > g.plotBottom) return -1;
    if (m.kind === "bar") {
      // The category runs down the y axis in a vertical layout.
      const along = g.vertical ? chartY - g.plotY : chartX - g.plotX;
      const at = Math.max(0, Math.min(g.n - 1, Math.floor(along / g.band)));
      return g.reversed ? g.n - 1 - at : at;
    }
    const step = g.plotW / (g.n - 1);
    const at = Math.max(0, Math.min(g.n - 1, Math.round((chartX - g.plotX) / step)));
    return g.reversed ? g.n - 1 - at : at;
  };

  // parseEventsOfWrapper: the tooltip listens to mouse events, and an axis
  // tooltip additionally to touchmove, whose handleTouchMove feeds the
  // changed touch into the mouse handler. A touch tap shows the tooltip
  // through the browser's compatibility mousemove and it stays until a tap
  // elsewhere fires mouseleave; a finger dragged across the plot keeps
  // scrubbing through touchmove even while the page scrolls. An item
  // tooltip (pie) attaches no wrapper touch events.
  const handleMouseMove = (e) => {
    if (m.kind === "pie") {
      const sector = e.target.closest(".recharts-sector");
      const idx = sector ? parseInt(sector.getAttribute("data-templ-chart-sector") || "-1", 10) : -1;
      if (idx < 0) {
        wrapper.style.visibility = "hidden";
        return;
      }
      positionTooltip(e, null, null, idx, parseInt(sector.getAttribute("data-templ-chart-pie") || "0", 10));
      return;
    }
    const rect = panel.getBoundingClientRect();
    const chartX = e.clientX - rect.left;
    const chartY = e.clientY - rect.top;
    const i = activeIndexAt(chartX, chartY);
    state.hoverActive = i >= 0;
    if (i < 0) {
      resolveTooltip();
      return;
    }
    state.activeIndex = i;
    showCursor(panel, m, state, i);
    showActiveDots(panel, m, state, i);
    // getActiveCoordinate: the category axis snaps to its tick and the
    // other one follows the pointer, so a vertical layout snaps y.
    const g = state.geom;
    if (m.kind === "radar" || m.kind === "radial") {
      positionTooltip(e, null, null, i);
      return;
    }
    const snap = g ? g.cats[i] : null;
    positionTooltip(e, g && g.vertical ? null : snap, g && g.vertical ? snap : null, i);
  };
  panel.addEventListener("mousemove", handleMouseMove);
  if (m.kind !== "pie") {
    panel.addEventListener("touchmove", (e) => {
      if (e.changedTouches != null && e.changedTouches.length > 0) {
        handleMouseMove(e.changedTouches[0]);
      }
    });
  }

  function positionTooltip(e, snapX, snapY, i, pieIndex = 0) {
    const wasHidden = wrapper.style.visibility !== "visible";
    wrapper.innerHTML = tooltipHTML(m, i, pieIndex);
    wrapper.style.visibility = wrapper.innerHTML ? "visible" : "hidden";
    const crect = panel.getBoundingClientRect();
    const tw = wrapper.offsetWidth;
    const th = wrapper.offsetHeight;
    const px = snapX != null ? snapX : e.clientX - crect.left;
    const py = snapY != null ? snapY : e.clientY - crect.top;
    // A dismissed tooltip stays hidden until its coordinate changes.
    if (state.dismissed) {
      if (px === state.dismissedAt.x && py === state.dismissedAt.y) {
        wrapper.style.visibility = "hidden";
      } else {
        state.dismissed = false;
      }
    }
    state.tooltipCoord = { x: px, y: py };
    const tx = tooltipTranslate(px, tw, 0, crect.width);
    const ty = tooltipTranslate(py, th, 0, crect.height);
    if (wasHidden) {
      // Appear in place like Recharts, the transition only trails while
      // the tooltip is already visible.
      wrapper.style.transition = "none";
      wrapper.style.transform = `translate(${tx}px, ${ty}px)`;
      void wrapper.offsetHeight;
      wrapper.style.transition = "transform 400ms ease";
      return;
    }
    wrapper.style.transform = `translate(${tx}px, ${ty}px)`;
  }

  panel.addEventListener("mouseleave", () => {
    state.hoverActive = false;
    resolveTooltip();
  });

  // displayDefaultTooltip: a Tooltip with a defaultIndex shows once on
  // mount, at the category's tick coordinate and halfway between the plot
  // top and the chart height, Recharts' (offset.top + height) / 2.
  const di = m.tooltip && m.tooltip.defaultIndex;
  if (typeof di === "number") {
    const show = () => {
      const g = state.geom;
      if (!g || !g.cats || di < 0 || di > g.cats.length - 1) return;
      const dep = (g.plotY + g.H) / 2;
      state.activeIndex = di;
      showCursor(panel, m, state, di);
      showActiveDots(panel, m, state, di);
      positionTooltip(null, g.vertical ? dep : g.cats[di], g.vertical ? g.cats[di] : dep, di);
    };
    if (state.geom) show();
    else state.onFirstRender = show;
  }

  // The keyboard interaction of Recharts' keyboardEventsMiddleware: the
  // first focus activates index 0, the arrow keys walk the categories and
  // stop at the ends, Enter toggles the interaction at the current index
  // and blur deactivates it but keeps the index.
  state.keyboard = { active: false, index: null };

  // spoofKeyboard shows the keyboard tooltip like Recharts spoofs a mouse
  // move: at the tick coordinate and offset.top plus half the height, and
  // only in the horizontal layout.
  const spoofKeyboard = () => {
    const g = state.geom;
    if (!g || !g.cats || g.vertical) return;
    const i = Math.min(Math.max(state.keyboard.index, 0), g.cats.length - 1);
    const rect = panel.getBoundingClientRect();
    const e = { clientX: rect.left + g.cats[i], clientY: rect.top + g.plotY + g.H / 2 };
    state.activeIndex = i;
    showCursor(panel, m, state, i);
    showActiveDots(panel, m, state, i);
    positionTooltip(e, g.cats[i], null, i);
  };

  // combineTooltipInteractionState: an active hover always wins, then the
  // active keyboard interaction, otherwise the tooltip hides. This is why
  // a touch tap stays where the finger is even though the tap also
  // focuses the surface.
  function resolveTooltip() {
    if (state.hoverActive) return;
    if (state.keyboard.active) {
      spoofKeyboard();
      return;
    }
    state.activeIndex = null;
    wrapper.style.visibility = "hidden";
    hideCursor(panel);
  }

  if (m.accessibilityLayer !== false) {
    // focusAction: only the first focus activates the keyboard
    // interaction, at index 0; a refocus after blur keeps the tooltip
    // hidden until the arrow keys move it again.
    panel.addEventListener("focusin", () => {
      if (state.keyboard.active) return;
      if (state.keyboard.index == null) {
        state.keyboard = { active: true, index: 0 };
        resolveTooltip();
      }
    });
    // blurAction deactivates the interaction but keeps the index.
    panel.addEventListener("focusout", () => {
      if (state.keyboard.active) {
        state.keyboard.active = false;
        resolveTooltip();
      }
    });
    panel.addEventListener("keydown", (e) => {
      const g = state.geom;
      if (!g || !g.cats || g.vertical) return;
      if (e.key === "Enter") {
        if (state.keyboard.index == null) return;
        state.keyboard.active = !state.keyboard.active;
        resolveTooltip();
        return;
      }
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const movement = e.key === "ArrowRight" ? 1 : -1;
      const next = state.keyboard.index == null ? (movement > 0 ? 0 : g.cats.length - 1) : state.keyboard.index + movement;
      if (next < 0 || next > g.cats.length - 1) return;
      state.keyboard = { active: true, index: next };
      resolveTooltip();
    });
  }
}

window.templ.lifecycle.register("script[data-templ-chart-model]", { init: initPanel });

// update(wrapper, model): renders the chart in a recharts-wrapper with
// another model, the server rendered pendant of new chart props.
window.templ.chart = {
  update(wrapper, model) {
    wrapper._templChartUpdate?.(model);
  },
};

// components/checkbox/checkbox.js
(function () {
  "use strict";

  // Vanilla port of Base UI's checkbox: the root span behavior comes from
  // checkbox/root/CheckboxRoot.tsx, the non-native button keyboard semantics
  // from internals/use-button/useButton.ts. Clicks and Space forward to the
  // visually hidden native input beside the root; the input's change event
  // syncs the state attributes back onto the root and indicator.

  const ROOT = '[data-slot="checkbox"]';
  // Base UI renders the hidden input right beside the root, without markers.
  const INPUT = ROOT + ' + input[type="checkbox"]';

  function inputOf(root) {
    const next = root.nextElementSibling;
    return next && next.matches(INPUT) ? next : null;
  }

  function rootOf(input) {
    return input.matches && input.matches(INPUT) ? input.previousElementSibling : null;
  }

  function isDisabled(root, input) {
    return (input && input.disabled) || root.getAttribute("aria-disabled") === "true";
  }

  function isReadOnly(root) {
    return root.getAttribute("aria-readonly") === "true";
  }

  // Port of utils/dispatchClickWithModifiers.ts: the constructed click keeps
  // the source event's modifier state and still runs native activation
  // behavior (toggling the input).
  function forwardClick(target, sourceEvent) {
    target.dispatchEvent(
      new PointerEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        detail: 0,
        shiftKey: sourceEvent.shiftKey,
        ctrlKey: sourceEvent.ctrlKey,
        altKey: sourceEvent.altKey,
        metaKey: sourceEvent.metaKey,
      }),
    );
  }

  function sync(root, input) {
    const checked = input.checked;
    // The input's indeterminate IDL property is the source of truth for the
    // mixed state (Base UI's indeterminate prop): a user click clears it
    // natively, scripts set it and dispatch change.
    const indeterminate = input.indeterminate;
    root.setAttribute("aria-checked", indeterminate ? "mixed" : String(checked));
    root.toggleAttribute("data-indeterminate", indeterminate);
    // useStateAttributesMapping: the mixed state renders neither
    // data-checked nor data-unchecked.
    root.toggleAttribute("data-checked", checked && !indeterminate);
    root.toggleAttribute("data-unchecked", !checked && !indeterminate);
    const indicator = root.querySelector('[data-slot="checkbox-indicator"]');
    if (indicator) {
      // Base UI unmounts the indicator while unchecked; we toggle [hidden].
      indicator.hidden = !checked && !indeterminate;
      indicator.toggleAttribute("data-indeterminate", indeterminate);
      indicator.toggleAttribute("data-checked", checked && !indeterminate);
      indicator.toggleAttribute("data-unchecked", !checked && !indeterminate);
    }
  }

  function requestCheckedChange(root, input, sourceEvent) {
    const nextChecked = !input.checked;
    const change = new CustomEvent("checkbox-change", {
      bubbles: true,
      cancelable: true,
      detail: { checked: nextChecked },
    });
    root.dispatchEvent(change);
    if (change.defaultPrevented || root.hasAttribute("data-templ-checked")) return;
    forwardClick(input, sourceEvent);
  }

  // CheckboxRoot onClick: cancel the click's default (a wrapping label would
  // otherwise forward it to the input a second time) and toggle through the
  // hidden input so the native change event fires.
  document.addEventListener("click", (e) => {
    const root = e.target.closest && e.target.closest(ROOT);
    if (!root) return;
    const input = inputOf(root);
    if (!input) return;
    if (isDisabled(root, input)) {
      // useButton prevents clicks on disabled non-native buttons.
      e.preventDefault();
      return;
    }
    if (isReadOnly(root)) return;
    e.preventDefault();
    requestCheckedChange(root, input, e);
  });

  document.addEventListener("change", (e) => {
    const input = e.target;
    if (!input.matches || !input.matches(INPUT)) return;
    const root = rootOf(input);
    if (root) sync(root, input);
  });

  document.addEventListener("keydown", (e) => {
    const root = e.target;
    if (!root.matches || !root.matches(ROOT)) return;
    const input = inputOf(root);
    if (isDisabled(root, input)) return;
    if (e.key === "Enter") {
      // CheckboxRoot onKeyDown: Enter never toggles the checkbox, it submits
      // the owning form through its default submitter
      // (@base-ui/utils/getDefaultFormSubmitter.ts).
      if (e.defaultPrevented) return;
      e.preventDefault();
      const form = input && input.form;
      if (!form) return;
      for (const candidate of form.elements) {
        const tagName = candidate.tagName;
        if ((tagName === "BUTTON" || tagName === "INPUT") && candidate.type === "submit") {
          candidate.click();
          return;
        }
      }
    } else if (e.key === " ") {
      // useButton: Space activates on keyup; prevent the page scroll.
      e.preventDefault();
    }
  });

  // useButton keyup: Space dispatches the click on the root itself, which the
  // click handler above forwards to the input.
  document.addEventListener("keyup", (e) => {
    const root = e.target;
    if (!root.matches || !root.matches(ROOT)) return;
    if (e.key !== " " || e.defaultPrevented) return;
    if (isDisabled(root, inputOf(root))) return;
    forwardClick(root, e);
  });

  // Focus on the hidden input (label clicks, programmatic focus) belongs on
  // the root (CheckboxRoot's input onFocus).
  document.addEventListener("focusin", (e) => {
    const input = e.target;
    if (!input.matches || !input.matches(INPUT)) return;
    const root = rootOf(input);
    if (root) root.focus();
  });

  let labelId = 0;

  function setup(root) {
    const input = inputOf(root);
    if (!input) return;
    // SSR'd mixed state: the input element has no indeterminate attribute,
    // so the root's data-indeterminate seeds the IDL property.
    if (root.hasAttribute("data-indeterminate")) {
      input.indeterminate = true;
    }
    // The clicks dispatched on the hidden input are an implementation detail
    // and must not reach ancestors, which already receive the original click
    // (CheckboxRoot's input onClick).
    input.addEventListener("click", (e) => e.stopPropagation());
    // useAriaLabelledBy fallback: the span control is labelled by the native
    // label associated with the hidden input.
    if (!root.hasAttribute("aria-labelledby") && !root.hasAttribute("aria-label")) {
      const label =
        input.parentElement && input.parentElement.tagName === "LABEL"
          ? input.parentElement
          : input.labels && input.labels[0];
      if (label) {
        if (!label.id) {
          labelId += 1;
          label.id = (input.id || "templ-checkbox-" + labelId) + "-label";
        }
        root.setAttribute("aria-labelledby", label.id);
      }
    }
    sync(root, input);
  }

  window.templ.lifecycle.register(ROOT, { init: setup });

  // The owner's API: setChecked is the pendant of the checked prop a page
  // renders a controlled checkbox with.
  window.templ = window.templ || {};
  window.templ.checkbox = {
    setChecked(root, checked) {
      const input = inputOf(root);
      if (!input) return;
      input.checked = checked;
      sync(root, input);
    },
  };
})();

// components/collapsible/collapsible.js
(function () {
  "use strict";

  const ROOT = '[data-slot="collapsible"]';
  const PANEL = '[data-slot="collapsible-content"]';

  function panelFor(trigger) {
    return document.getElementById(trigger.getAttribute("data-templ-controls") || "");
  }

  // A trigger merged onto another component keeps that component's slot
  // (Base UI render prop), so the trigger is whatever links a panel. A
  // collapsible without a panel still has its own trigger slot.
  function isTrigger(el) {
    const panel = panelFor(el);
    return panel ? panel.matches(PANEL) : el.matches('[data-slot="collapsible-trigger"]');
  }

  function triggerOf(target) {
    const trigger = target.closest("[data-templ-controls]");
    return trigger && isTrigger(trigger) ? trigger : null;
  }

  // Base UI's CollapsiblePanel exposes its size as these variables.
  const VARS = "--collapsible-panel";

  // apply renders the root's open state on the root, its triggers and its
  // panel. The root and the triggers render the transition status with the
  // panel.
  function apply(root, isOpen) {
    const own = (el) => el.closest(ROOT) === root;
    root.toggleAttribute("data-open", isOpen);
    root.toggleAttribute("data-closed", !isOpen);
    const triggers = [...root.querySelectorAll("[data-templ-controls]")].filter((t) => own(t) && isTrigger(t));
    for (const trigger of triggers) {
      trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
      trigger.toggleAttribute("data-panel-open", isOpen);
      // CollapsibleTrigger renders aria-controls while open.
      if (isOpen) trigger.setAttribute("aria-controls", trigger.getAttribute("data-templ-controls"));
      else trigger.removeAttribute("aria-controls");
    }
    // The trigger's mapping renders data-panel-open, not data-open.
    const shared = { parts: [root], styleParts: triggers };
    const panel = [...root.querySelectorAll(PANEL)].find(own);
    if (panel) {
      if (isOpen) window.templ.collapsiblePanel.open(panel, VARS, shared);
      else window.templ.collapsiblePanel.close(panel, VARS, null, shared);
      return;
    }
    if (isOpen) {
      window.templ.transition.open(shared, null);
      return;
    }
    // The panel's animations end a close (useOpenChangeComplete sets mounted
    // false); without a panel the status stays ending.
    window.templ.transition.reset(shared, false);
    requestAnimationFrame(() => {
      if (root.hasAttribute("data-open")) return;
      [root, ...triggers].forEach((part) => part.setAttribute("data-ending-style", ""));
    });
  }

  function toggle(trigger) {
    const root = trigger.closest(ROOT);
    if (!root || root.hasAttribute("data-disabled")) return;
    const isOpen = !root.hasAttribute("data-open");
    const accepted = root.dispatchEvent(
      new CustomEvent("collapsible-open-change", {
        bubbles: true,
        cancelable: true,
        detail: { open: isOpen },
      }),
    );
    if (!accepted || root.hasAttribute("data-templ-open")) return;
    apply(root, isOpen);
  }

  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const trigger = triggerOf(e.target);
    if (trigger) toggle(trigger);
  });

  window.templ.lifecycle.register(PANEL, {
    init: (panel) => window.templ.collapsiblePanel.mount(panel, VARS, !panel.hidden),
  });

  // The owner's API: setOpen is the pendant of the open prop a page renders
  // a controlled collapsible with.
  window.templ.collapsible = {
    setOpen(root, open) {
      apply(root, open);
    },
  };
})();

// components/dialog/dialog.js
(function () {
  "use strict";

  // Vanilla port of Base UI's Dialog (packages/react/src/dialog): the portal
  // node, backdrop and popup are SSRd divs. The script wires the blocks in
  // components/baseui (portal, transition status, dismiss, focus manager,
  // scroll lock) the way DialogRoot and DialogPopup use them. "Unmount" is
  // the portal node getting [hidden] again.

  // ----- registry ------------------------------------------------------------

  // Popup element -> per-dialog state. The open stack orders open dialogs by
  // open time (last = topmost), like Base UI's nested dialog counts.
  const dialogs = new Map();
  const openStack = [];

  // A dialog popup (Dialog, Sheet, AlertDialog) is the dialog or alertdialog
  // element carrying Base UI's modal prop; the popover popup has role dialog
  // too but no modal prop. Its parent is the portal node (data-base-ui-portal)
  // that holds the backdrop and the popup.
  const POPUP = '[role="dialog"][data-templ-modal], [role="alertdialog"][data-templ-modal]';
  // Base UI's Dialog.Backdrop renders role="presentation".
  const BACKDROP = ':scope > [role="presentation"]';

  function getDialog(target) {
    if (!target) return null;
    if (typeof target === "string") {
      const el = document.getElementById(target);
      return el && el.matches(POPUP) ? el : null;
    }
    if (target.matches?.(POPUP)) return target;
    return target.closest?.(POPUP) || null;
  }

  function stateOf(target) {
    const popup = getDialog(target);
    return popup ? dialogs.get(popup) : null;
  }

  function dialogFor(element) {
    // Dialog.Close links through context in Base UI; its port marker carries
    // the dialog id when the close sits outside the popup.
    const id =
      element.getAttribute("data-templ-controls") || element.getAttribute("data-templ-dialog-close");
    if (id) return getDialog(id);
    return getDialog(element);
  }

  function triggersFor(popup) {
    if (!popup.id) return [];
    return document.querySelectorAll(
      '[data-base-ui-click-trigger][data-templ-controls="' + popup.id + '"]',
    );
  }

  function isModal(state) {
    return state.popup.getAttribute("data-templ-modal") !== "false";
  }

  // ----- interaction type ----------------------------------------------------

  // FloatingFocusManager tracks the last pointer/keyboard interaction to pick
  // touch initial focus and keyboard-visible return focus.
  let lastInteractionType = "";
  document.addEventListener(
    "pointerdown",
    (event) => {
      lastInteractionType = event.pointerType || "mouse";
    },
    true,
  );
  document.addEventListener(
    "keydown",
    () => {
      lastInteractionType = "keyboard";
    },
    true,
  );

  // ----- aria wiring (useDialogTitle/-Description registration) --------------

  function wireAria(state) {
    const popup = state.popup;
    const title = popup.querySelector("[data-templ-dialog-title]");
    if (title) {
      if (!title.id) title.id = popup.id + "-title";
      popup.setAttribute("aria-labelledby", title.id);
    } else {
      popup.removeAttribute("aria-labelledby");
    }
    const description = popup.querySelector("[data-templ-dialog-description]");
    if (description) {
      if (!description.id) description.id = popup.id + "-description";
      popup.setAttribute("aria-describedby", description.id);
    } else {
      popup.removeAttribute("aria-describedby");
    }
  }

  // ----- transition lifecycle ------------------------------------------------

  // The parts that render the transition status, popup first.
  function partsOf(state) {
    return [state.popup, state.backdrop];
  }

  // ----- nested dialog bookkeeping ------------------------------------------

  // A dialog is nested when its hidden portal node was SSRd inside another
  // dialog's content — the DOM pendant of Base UI's parent DialogRootContext. The
  // relation is recorded at registration (see ensureDialog); parentOf resolves
  // it to the parent's live state.
  function parentOf(state) {
    const parentId = state.root._templParent;
    return parentId ? stateOf(parentId) : null;
  }

  function nestedOpenCount(state) {
    return openStack.filter((other) => {
      for (let p = parentOf(other); p; p = parentOf(p)) {
        if (p === state) return true;
      }
      return false;
    }).length;
  }

  function updateNestedAttributes() {
    openStack.forEach((state) => {
      const count = nestedOpenCount(state);
      state.popup.style.setProperty("--nested-dialogs", String(count));
      state.popup.toggleAttribute("data-nested-dialog-open", count > 0);
    });
  }

  function isTopmost(state) {
    return nestedOpenCount(state) === 0;
  }

  // ----- open / close --------------------------------------------------------

  // DialogTrigger renders aria-controls while the popup is open
  // (triggerPopupId).
  function updateTriggers(state, isOpen) {
    triggersFor(state.popup).forEach((trigger) => {
      trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
      trigger.toggleAttribute("data-popup-open", isOpen);
      if (isOpen) trigger.setAttribute("aria-controls", state.popup.id);
      else trigger.removeAttribute("aria-controls");
    });
  }

  // DialogPortal renders an InternalBackdrop for a modal dialog while it is
  // mounted: fixed over the viewport, inert while closing, and useDismiss
  // treats it as a backdrop.
  function createInternalBackdrop() {
    const backdrop = document.createElement("div");
    backdrop.setAttribute("role", "presentation");
    backdrop.setAttribute("data-base-ui-inert", "");
    backdrop.style.cssText = "position:fixed;inset:0;user-select:none;-webkit-user-select:none";
    return backdrop;
  }

  function openDialog(target, trigger) {
    const state = stateOf(target);
    if (!state || state.open) return;

    const popup = state.popup;
    state.openType = trigger ? lastInteractionType || "mouse" : null;
    state.trigger =
      trigger && trigger instanceof Element ? trigger : triggersFor(popup)[0] || null;

    state.open = true;
    openStack.push(state);
    updateNestedAttributes();
    startDismiss(state);

    window.templ.portal.render(state.root);
    state.root.hidden = false;
    if (isModal(state)) {
      state.internalBackdrop ??= createInternalBackdrop();
      state.internalBackdrop.inert = false;
      state.root.prepend(state.internalBackdrop);
    }

    wireAria(state);

    window.templ.transition.open(partsOf(state));

    if (isModal(state)) {
      state.releaseScroll = window.templ.scrollLock.acquire(popup);
    }

    updateTriggers(state, true);

    // DialogPopup's FloatingFocusManager, mounted until the exit animation
    // finished. Opened by touch the popup takes focus, so the virtual
    // keyboard stays closed (createDefaultInitialFocus).
    if (state.focus) {
      state.focus.open();
    } else {
      state.focus = window.templ.focusManager.useFloatingFocusManager({
        floating: popup,
        reference: state.trigger,
        triggers: triggersFor(popup),
        modal: isModal(state),
        openInteractionType: state.openType,
        initialFocus: (interactionType) => (interactionType === "touch" ? popup : true),
        restoreFocus: "popup",
        closeOnFocusOut: !popup.hasAttribute("data-templ-disable-pointer-dismissal"),
        onOpenChange: (open) => requestOpenChange(popup, open),
      });
    }
  }

  function closeDialog(target) {
    const state = stateOf(target);
    if (!state || !state.open) return;

    const popup = state.popup;
    state.open = false;
    stopDismiss(state);
    const index = openStack.indexOf(state);
    if (index !== -1) openStack.splice(index, 1);
    updateNestedAttributes();

    // Base UI order on open=false: the transition status flips to ending,
    // aria-hidden marking and the scroll lock release immediately, the
    // popup unmounts (and focus returns) once the exit animation finishes.
    state.focus?.close();
    if (state.internalBackdrop) state.internalBackdrop.inert = true;
    window.templ.transition.close(partsOf(state), popup, () => {
      state.root.hidden = true;
      popup.style.removeProperty("--nested-dialogs");
      popup.removeAttribute("data-nested-dialog-open");
      // Unmounting the focus manager returns focus.
      state.focus?.unmount();
      state.focus = null;
      state.internalBackdrop?.remove();
      // onOpenChangeComplete(false) pendant: fires once the exit animation
      // finished and the dialog unmounted (command.js resets its palette on
      // this).
      popup.dispatchEvent(new CustomEvent("dialog-close", { bubbles: true }));
    });
    state.releaseScroll?.();
    state.releaseScroll = null;
    updateTriggers(state, false);
  }

  function isDialogOpen(target) {
    return stateOf(target)?.open || false;
  }

  function requestOpenChange(target, nextOpen, trigger) {
    const state = stateOf(target);
    if (!state || state.open === nextOpen) return false;
    const accepted = state.popup.dispatchEvent(
      new CustomEvent("dialog-open-change", {
        bubbles: true,
        cancelable: true,
        detail: { open: nextOpen },
      }),
    );
    if (!accepted || state.popup.hasAttribute("data-templ-open")) return false;
    if (nextOpen) openDialog(state.popup, trigger);
    else closeDialog(state.popup);
    return true;
  }

  function toggleDialog(target, trigger) {
    requestOpenChange(target, !isDialogOpen(target), trigger);
  }

  // ----- dismissal (useDismiss, options from useDialogRoot) ------------------

  function startDismiss(state) {
    const popup = state.popup;
    state.dismiss = window.templ.dismiss.useDismiss({
      floating: popup,
      reference: triggersFor(popup),
      // A nested open dialog blocks its parent.
      escapeKey: () => isTopmost(state),
      // With a backdrop the dismissal waits for the click, so a press that
      // starts inside and is released over the backdrop never dismisses.
      // Modal is a boolean here, Base UI's "trap-focus" mode does not exist.
      outsidePressEvent: () => (state.internalBackdrop?.isConnected || state.backdrop) ? "intentional" : { mouse: "intentional", touch: "sloppy" },
      outsidePress(event) {
        if ("button" in event && event.button !== 0) return false;
        if ("touches" in event && event.touches.length !== 1) return false;
        if (!isTopmost(state) || popup.hasAttribute("data-templ-disable-pointer-dismissal")) return false;
        // A modal dialog closes only on its own backdrop, which supports
        // several modal dialogs that are not nested.
        if (!isModal(state)) return true;
        const target = event.target;
        const internalBackdrop = state.internalBackdrop?.isConnected ? state.internalBackdrop : null;
        if (!state.backdrop && !internalBackdrop) return true;
        return target === state.backdrop || target === internalBackdrop ||
          (target.contains(popup) && !target.hasAttribute("data-base-ui-portal"));
      },
      onOpenChange: (open) => requestOpenChange(popup, open),
    });
  }

  function stopDismiss(state) {
    state.dismiss?.();
    state.dismiss = null;
  }

  // ----- initialization ------------------------------------------------------

  function ensureDialog(popup) {
    if (!popup || dialogs.has(popup)) return dialogs.get(popup) || null;
    const root = popup.parentElement;

    const parentPopup = root.parentElement?.closest(POPUP);
    if (parentPopup?.id) root._templParent = parentPopup.id;

    const state = {
      root,
      popup,
      backdrop: root.querySelector(BACKDROP),
      open: false,
      trigger: null,
      openType: null,
      focus: null,
      internalBackdrop: null,
      releaseScroll: null,
    };
    dialogs.set(popup, state);

    // A nested dialog renders no backdrop in Base UI (DialogBackdrop's
    // enabled: !nested); the parent's backdrop keeps covering the page.
    if (root._templParent) {
      popup.setAttribute("data-nested", "");
      if (state.backdrop) state.backdrop.hidden = true;
    }

    wireAria(state);
    return state;
  }

  // Fully retire a dialog: undo aria-hidden marking, release the scroll
  // lock and remove the portaled DOM. Used when an htmx/datastar swap
  // removed the dialog's source from the page or replaced it with a fresh
  // hidden portal node.
  function destroyDialog(popup) {
    const state = dialogs.get(popup);
    if (!state) {
      popup.parentElement?.remove();
      return;
    }
    window.templ.transition.reset(partsOf(state), false);
    stopDismiss(state);
    state.focus?.unmount();
    state.focus = null;
    const index = openStack.indexOf(state);
    if (index !== -1) openStack.splice(index, 1);
    const wasOpen = state.open;
    state.open = false;
    updateNestedAttributes();
    state.releaseScroll?.();
    state.releaseScroll = null;
    if (wasOpen) popup.dispatchEvent(new CustomEvent("dialog-close", { bubbles: true }));
    // A morph that took out only the popup left its root to the new popup.
    if (popup.parentElement === state.root) window.templ.portal.remove(state.root);
    dialogs.delete(popup);
  }

  // DialogTrigger's useClick with its default click event. Base UI's
  // DialogTrigger identifier is shared with PopoverTrigger and DrawerTrigger;
  // only triggers whose data-templ-controls names a dialog popup are ours.
  window.templ.lifecycle.register("[data-base-ui-click-trigger][data-templ-controls]", {
    init(trigger) {
      if (!dialogFor(trigger)) return;
      trigger._templDialogClick = window.templ.click.useClick(trigger, {
        isOpen: () => isDialogOpen(dialogFor(trigger)),
        onOpenChange: (nextOpen) => requestOpenChange(dialogFor(trigger), nextOpen, trigger),
      });
    },
    destroy(trigger) {
      trigger._templDialogClick?.();
      trigger._templDialogClick = null;
    },
  });

  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const closeButton = event.target.closest("[data-templ-dialog-close]");
    if (closeButton) {
      requestOpenChange(dialogFor(closeButton), false);
    }
  });

  // A dialog lives as long as its SSR declaration site (the portal owner)
  // stays in the document, including trigger-less programmatic dialogs.
  // Unmounting retires it: aria-hidden marking, scroll lock, portaled DOM.
  window.templ.lifecycle.register(POPUP, {
    init(popup) {
      if (!ensureDialog(popup)) return;
      // Server-side open state (Base UI open or defaultOpen).
      if (popup.getAttribute("data-templ-open") === "true" || popup.hasAttribute("data-templ-default-open")) {
        openDialog(popup);
      }
    },
    destroy: destroyDialog,
  });

  window.templ = window.templ || {};
  window.templ.dialog = {
    open: openDialog,
    close: closeDialog,
    toggle: toggleDialog,
    isOpen: isDialogOpen,
  };
})();

// components/dropdownmenu/dropdownmenu.js
(function () {
  // shadcn's dropdown menu on Base UI's Menu: a root menu with its MenuTrigger
  // (components/baseui/menu_root.js). Base UI's MenuTrigger renders no
  // identifier: a menu trigger is whatever has aria-haspopup="menu" and links
  // a menu popup (data-templ-controls). The element may carry another
  // component's slot (sidebar.MenuButton).
  window.templ.menuRoot.create({
    slot: "dropdown-menu",
    event: "dropdownmenu",
    trigger: '[aria-haspopup="menu"][data-templ-controls]',
    // shadcn's DropdownMenuSubContent.
    subPositioning: { side: "right", align: "start", sideOffset: 0, alignOffset: -3 },
  });
})();

// components/floatingui/floating_ui_core.js
// @floating-ui/core 1.7.5, dist/floating-ui.core.umd.js, the version @base-ui/react
// 1.6.0 resolves at the pin in plans/UPSTREAM.md.
(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined' ? factory(exports) :
  typeof define === 'function' && define.amd ? define(['exports'], factory) :
  (global = typeof globalThis !== 'undefined' ? globalThis : global || self, factory(global.FloatingUICore = {}));
})(this, (function (exports) { 'use strict';

  /**
   * Custom positioning reference element.
   * @see https://floating-ui.com/docs/virtual-elements
   */

  const sides = ['top', 'right', 'bottom', 'left'];
  const alignments = ['start', 'end'];
  const placements = /*#__PURE__*/sides.reduce((acc, side) => acc.concat(side, side + "-" + alignments[0], side + "-" + alignments[1]), []);
  const min = Math.min;
  const max = Math.max;
  const oppositeSideMap = {
    left: 'right',
    right: 'left',
    bottom: 'top',
    top: 'bottom'
  };
  function clamp(start, value, end) {
    return max(start, min(value, end));
  }
  function evaluate(value, param) {
    return typeof value === 'function' ? value(param) : value;
  }
  function getSide(placement) {
    return placement.split('-')[0];
  }
  function getAlignment(placement) {
    return placement.split('-')[1];
  }
  function getOppositeAxis(axis) {
    return axis === 'x' ? 'y' : 'x';
  }
  function getAxisLength(axis) {
    return axis === 'y' ? 'height' : 'width';
  }
  function getSideAxis(placement) {
    const firstChar = placement[0];
    return firstChar === 't' || firstChar === 'b' ? 'y' : 'x';
  }
  function getAlignmentAxis(placement) {
    return getOppositeAxis(getSideAxis(placement));
  }
  function getAlignmentSides(placement, rects, rtl) {
    if (rtl === void 0) {
      rtl = false;
    }
    const alignment = getAlignment(placement);
    const alignmentAxis = getAlignmentAxis(placement);
    const length = getAxisLength(alignmentAxis);
    let mainAlignmentSide = alignmentAxis === 'x' ? alignment === (rtl ? 'end' : 'start') ? 'right' : 'left' : alignment === 'start' ? 'bottom' : 'top';
    if (rects.reference[length] > rects.floating[length]) {
      mainAlignmentSide = getOppositePlacement(mainAlignmentSide);
    }
    return [mainAlignmentSide, getOppositePlacement(mainAlignmentSide)];
  }
  function getExpandedPlacements(placement) {
    const oppositePlacement = getOppositePlacement(placement);
    return [getOppositeAlignmentPlacement(placement), oppositePlacement, getOppositeAlignmentPlacement(oppositePlacement)];
  }
  function getOppositeAlignmentPlacement(placement) {
    return placement.includes('start') ? placement.replace('start', 'end') : placement.replace('end', 'start');
  }
  const lrPlacement = ['left', 'right'];
  const rlPlacement = ['right', 'left'];
  const tbPlacement = ['top', 'bottom'];
  const btPlacement = ['bottom', 'top'];
  function getSideList(side, isStart, rtl) {
    switch (side) {
      case 'top':
      case 'bottom':
        if (rtl) return isStart ? rlPlacement : lrPlacement;
        return isStart ? lrPlacement : rlPlacement;
      case 'left':
      case 'right':
        return isStart ? tbPlacement : btPlacement;
      default:
        return [];
    }
  }
  function getOppositeAxisPlacements(placement, flipAlignment, direction, rtl) {
    const alignment = getAlignment(placement);
    let list = getSideList(getSide(placement), direction === 'start', rtl);
    if (alignment) {
      list = list.map(side => side + "-" + alignment);
      if (flipAlignment) {
        list = list.concat(list.map(getOppositeAlignmentPlacement));
      }
    }
    return list;
  }
  function getOppositePlacement(placement) {
    const side = getSide(placement);
    return oppositeSideMap[side] + placement.slice(side.length);
  }
  function expandPaddingObject(padding) {
    return {
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      ...padding
    };
  }
  function getPaddingObject(padding) {
    return typeof padding !== 'number' ? expandPaddingObject(padding) : {
      top: padding,
      right: padding,
      bottom: padding,
      left: padding
    };
  }
  function rectToClientRect(rect) {
    const {
      x,
      y,
      width,
      height
    } = rect;
    return {
      width,
      height,
      top: y,
      left: x,
      right: x + width,
      bottom: y + height,
      x,
      y
    };
  }

  function computeCoordsFromPlacement(_ref, placement, rtl) {
    let {
      reference,
      floating
    } = _ref;
    const sideAxis = getSideAxis(placement);
    const alignmentAxis = getAlignmentAxis(placement);
    const alignLength = getAxisLength(alignmentAxis);
    const side = getSide(placement);
    const isVertical = sideAxis === 'y';
    const commonX = reference.x + reference.width / 2 - floating.width / 2;
    const commonY = reference.y + reference.height / 2 - floating.height / 2;
    const commonAlign = reference[alignLength] / 2 - floating[alignLength] / 2;
    let coords;
    switch (side) {
      case 'top':
        coords = {
          x: commonX,
          y: reference.y - floating.height
        };
        break;
      case 'bottom':
        coords = {
          x: commonX,
          y: reference.y + reference.height
        };
        break;
      case 'right':
        coords = {
          x: reference.x + reference.width,
          y: commonY
        };
        break;
      case 'left':
        coords = {
          x: reference.x - floating.width,
          y: commonY
        };
        break;
      default:
        coords = {
          x: reference.x,
          y: reference.y
        };
    }
    switch (getAlignment(placement)) {
      case 'start':
        coords[alignmentAxis] -= commonAlign * (rtl && isVertical ? -1 : 1);
        break;
      case 'end':
        coords[alignmentAxis] += commonAlign * (rtl && isVertical ? -1 : 1);
        break;
    }
    return coords;
  }

  /**
   * Resolves with an object of overflow side offsets that determine how much the
   * element is overflowing a given clipping boundary on each side.
   * - positive = overflowing the boundary by that number of pixels
   * - negative = how many pixels left before it will overflow
   * - 0 = lies flush with the boundary
   * @see https://floating-ui.com/docs/detectOverflow
   */
  async function detectOverflow(state, options) {
    var _await$platform$isEle;
    if (options === void 0) {
      options = {};
    }
    const {
      x,
      y,
      platform,
      rects,
      elements,
      strategy
    } = state;
    const {
      boundary = 'clippingAncestors',
      rootBoundary = 'viewport',
      elementContext = 'floating',
      altBoundary = false,
      padding = 0
    } = evaluate(options, state);
    const paddingObject = getPaddingObject(padding);
    const altContext = elementContext === 'floating' ? 'reference' : 'floating';
    const element = elements[altBoundary ? altContext : elementContext];
    const clippingClientRect = rectToClientRect(await platform.getClippingRect({
      element: ((_await$platform$isEle = await (platform.isElement == null ? void 0 : platform.isElement(element))) != null ? _await$platform$isEle : true) ? element : element.contextElement || (await (platform.getDocumentElement == null ? void 0 : platform.getDocumentElement(elements.floating))),
      boundary,
      rootBoundary,
      strategy
    }));
    const rect = elementContext === 'floating' ? {
      x,
      y,
      width: rects.floating.width,
      height: rects.floating.height
    } : rects.reference;
    const offsetParent = await (platform.getOffsetParent == null ? void 0 : platform.getOffsetParent(elements.floating));
    const offsetScale = (await (platform.isElement == null ? void 0 : platform.isElement(offsetParent))) ? (await (platform.getScale == null ? void 0 : platform.getScale(offsetParent))) || {
      x: 1,
      y: 1
    } : {
      x: 1,
      y: 1
    };
    const elementClientRect = rectToClientRect(platform.convertOffsetParentRelativeRectToViewportRelativeRect ? await platform.convertOffsetParentRelativeRectToViewportRelativeRect({
      elements,
      rect,
      offsetParent,
      strategy
    }) : rect);
    return {
      top: (clippingClientRect.top - elementClientRect.top + paddingObject.top) / offsetScale.y,
      bottom: (elementClientRect.bottom - clippingClientRect.bottom + paddingObject.bottom) / offsetScale.y,
      left: (clippingClientRect.left - elementClientRect.left + paddingObject.left) / offsetScale.x,
      right: (elementClientRect.right - clippingClientRect.right + paddingObject.right) / offsetScale.x
    };
  }

  // Maximum number of resets that can occur before bailing to avoid infinite reset loops.
  const MAX_RESET_COUNT = 50;

  /**
   * Computes the `x` and `y` coordinates that will place the floating element
   * next to a given reference element.
   *
   * This export does not have any `platform` interface logic. You will need to
   * write one for the platform you are using Floating UI with.
   */
  const computePosition = async (reference, floating, config) => {
    const {
      placement = 'bottom',
      strategy = 'absolute',
      middleware = [],
      platform
    } = config;
    const platformWithDetectOverflow = platform.detectOverflow ? platform : {
      ...platform,
      detectOverflow
    };
    const rtl = await (platform.isRTL == null ? void 0 : platform.isRTL(floating));
    let rects = await platform.getElementRects({
      reference,
      floating,
      strategy
    });
    let {
      x,
      y
    } = computeCoordsFromPlacement(rects, placement, rtl);
    let statefulPlacement = placement;
    let resetCount = 0;
    const middlewareData = {};
    for (let i = 0; i < middleware.length; i++) {
      const currentMiddleware = middleware[i];
      if (!currentMiddleware) {
        continue;
      }
      const {
        name,
        fn
      } = currentMiddleware;
      const {
        x: nextX,
        y: nextY,
        data,
        reset
      } = await fn({
        x,
        y,
        initialPlacement: placement,
        placement: statefulPlacement,
        strategy,
        middlewareData,
        rects,
        platform: platformWithDetectOverflow,
        elements: {
          reference,
          floating
        }
      });
      x = nextX != null ? nextX : x;
      y = nextY != null ? nextY : y;
      middlewareData[name] = {
        ...middlewareData[name],
        ...data
      };
      if (reset && resetCount < MAX_RESET_COUNT) {
        resetCount++;
        if (typeof reset === 'object') {
          if (reset.placement) {
            statefulPlacement = reset.placement;
          }
          if (reset.rects) {
            rects = reset.rects === true ? await platform.getElementRects({
              reference,
              floating,
              strategy
            }) : reset.rects;
          }
          ({
            x,
            y
          } = computeCoordsFromPlacement(rects, statefulPlacement, rtl));
        }
        i = -1;
      }
    }
    return {
      x,
      y,
      placement: statefulPlacement,
      strategy,
      middlewareData
    };
  };

  /**
   * Provides data to position an inner element of the floating element so that it
   * appears centered to the reference element.
   * @see https://floating-ui.com/docs/arrow
   */
  const arrow = options => ({
    name: 'arrow',
    options,
    async fn(state) {
      const {
        x,
        y,
        placement,
        rects,
        platform,
        elements,
        middlewareData
      } = state;
      // Since `element` is required, we don't Partial<> the type.
      const {
        element,
        padding = 0
      } = evaluate(options, state) || {};
      if (element == null) {
        return {};
      }
      const paddingObject = getPaddingObject(padding);
      const coords = {
        x,
        y
      };
      const axis = getAlignmentAxis(placement);
      const length = getAxisLength(axis);
      const arrowDimensions = await platform.getDimensions(element);
      const isYAxis = axis === 'y';
      const minProp = isYAxis ? 'top' : 'left';
      const maxProp = isYAxis ? 'bottom' : 'right';
      const clientProp = isYAxis ? 'clientHeight' : 'clientWidth';
      const endDiff = rects.reference[length] + rects.reference[axis] - coords[axis] - rects.floating[length];
      const startDiff = coords[axis] - rects.reference[axis];
      const arrowOffsetParent = await (platform.getOffsetParent == null ? void 0 : platform.getOffsetParent(element));
      let clientSize = arrowOffsetParent ? arrowOffsetParent[clientProp] : 0;

      // DOM platform can return `window` as the `offsetParent`.
      if (!clientSize || !(await (platform.isElement == null ? void 0 : platform.isElement(arrowOffsetParent)))) {
        clientSize = elements.floating[clientProp] || rects.floating[length];
      }
      const centerToReference = endDiff / 2 - startDiff / 2;

      // If the padding is large enough that it causes the arrow to no longer be
      // centered, modify the padding so that it is centered.
      const largestPossiblePadding = clientSize / 2 - arrowDimensions[length] / 2 - 1;
      const minPadding = min(paddingObject[minProp], largestPossiblePadding);
      const maxPadding = min(paddingObject[maxProp], largestPossiblePadding);

      // Make sure the arrow doesn't overflow the floating element if the center
      // point is outside the floating element's bounds.
      const min$1 = minPadding;
      const max = clientSize - arrowDimensions[length] - maxPadding;
      const center = clientSize / 2 - arrowDimensions[length] / 2 + centerToReference;
      const offset = clamp(min$1, center, max);

      // If the reference is small enough that the arrow's padding causes it to
      // to point to nothing for an aligned placement, adjust the offset of the
      // floating element itself. To ensure `shift()` continues to take action,
      // a single reset is performed when this is true.
      const shouldAddOffset = !middlewareData.arrow && getAlignment(placement) != null && center !== offset && rects.reference[length] / 2 - (center < min$1 ? minPadding : maxPadding) - arrowDimensions[length] / 2 < 0;
      const alignmentOffset = shouldAddOffset ? center < min$1 ? center - min$1 : center - max : 0;
      return {
        [axis]: coords[axis] + alignmentOffset,
        data: {
          [axis]: offset,
          centerOffset: center - offset - alignmentOffset,
          ...(shouldAddOffset && {
            alignmentOffset
          })
        },
        reset: shouldAddOffset
      };
    }
  });

  function getPlacementList(alignment, autoAlignment, allowedPlacements) {
    const allowedPlacementsSortedByAlignment = alignment ? [...allowedPlacements.filter(placement => getAlignment(placement) === alignment), ...allowedPlacements.filter(placement => getAlignment(placement) !== alignment)] : allowedPlacements.filter(placement => getSide(placement) === placement);
    return allowedPlacementsSortedByAlignment.filter(placement => {
      if (alignment) {
        return getAlignment(placement) === alignment || (autoAlignment ? getOppositeAlignmentPlacement(placement) !== placement : false);
      }
      return true;
    });
  }
  /**
   * Optimizes the visibility of the floating element by choosing the placement
   * that has the most space available automatically, without needing to specify a
   * preferred placement. Alternative to `flip`.
   * @see https://floating-ui.com/docs/autoPlacement
   */
  const autoPlacement = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      name: 'autoPlacement',
      options,
      async fn(state) {
        var _middlewareData$autoP, _middlewareData$autoP2, _placementsThatFitOnE;
        const {
          rects,
          middlewareData,
          placement,
          platform,
          elements
        } = state;
        const {
          crossAxis = false,
          alignment,
          allowedPlacements = placements,
          autoAlignment = true,
          ...detectOverflowOptions
        } = evaluate(options, state);
        const placements$1 = alignment !== undefined || allowedPlacements === placements ? getPlacementList(alignment || null, autoAlignment, allowedPlacements) : allowedPlacements;
        const overflow = await platform.detectOverflow(state, detectOverflowOptions);
        const currentIndex = ((_middlewareData$autoP = middlewareData.autoPlacement) == null ? void 0 : _middlewareData$autoP.index) || 0;
        const currentPlacement = placements$1[currentIndex];
        if (currentPlacement == null) {
          return {};
        }
        const alignmentSides = getAlignmentSides(currentPlacement, rects, await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating)));

        // Make `computeCoords` start from the right place.
        if (placement !== currentPlacement) {
          return {
            reset: {
              placement: placements$1[0]
            }
          };
        }
        const currentOverflows = [overflow[getSide(currentPlacement)], overflow[alignmentSides[0]], overflow[alignmentSides[1]]];
        const allOverflows = [...(((_middlewareData$autoP2 = middlewareData.autoPlacement) == null ? void 0 : _middlewareData$autoP2.overflows) || []), {
          placement: currentPlacement,
          overflows: currentOverflows
        }];
        const nextPlacement = placements$1[currentIndex + 1];

        // There are more placements to check.
        if (nextPlacement) {
          return {
            data: {
              index: currentIndex + 1,
              overflows: allOverflows
            },
            reset: {
              placement: nextPlacement
            }
          };
        }
        const placementsSortedByMostSpace = allOverflows.map(d => {
          const alignment = getAlignment(d.placement);
          return [d.placement, alignment && crossAxis ?
          // Check along the mainAxis and main crossAxis side.
          d.overflows.slice(0, 2).reduce((acc, v) => acc + v, 0) :
          // Check only the mainAxis.
          d.overflows[0], d.overflows];
        }).sort((a, b) => a[1] - b[1]);
        const placementsThatFitOnEachSide = placementsSortedByMostSpace.filter(d => d[2].slice(0,
        // Aligned placements should not check their opposite crossAxis
        // side.
        getAlignment(d[0]) ? 2 : 3).every(v => v <= 0));
        const resetPlacement = ((_placementsThatFitOnE = placementsThatFitOnEachSide[0]) == null ? void 0 : _placementsThatFitOnE[0]) || placementsSortedByMostSpace[0][0];
        if (resetPlacement !== placement) {
          return {
            data: {
              index: currentIndex + 1,
              overflows: allOverflows
            },
            reset: {
              placement: resetPlacement
            }
          };
        }
        return {};
      }
    };
  };

  /**
   * Optimizes the visibility of the floating element by flipping the `placement`
   * in order to keep it in view when the preferred placement(s) will overflow the
   * clipping boundary. Alternative to `autoPlacement`.
   * @see https://floating-ui.com/docs/flip
   */
  const flip = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      name: 'flip',
      options,
      async fn(state) {
        var _middlewareData$arrow, _middlewareData$flip;
        const {
          placement,
          middlewareData,
          rects,
          initialPlacement,
          platform,
          elements
        } = state;
        const {
          mainAxis: checkMainAxis = true,
          crossAxis: checkCrossAxis = true,
          fallbackPlacements: specifiedFallbackPlacements,
          fallbackStrategy = 'bestFit',
          fallbackAxisSideDirection = 'none',
          flipAlignment = true,
          ...detectOverflowOptions
        } = evaluate(options, state);

        // If a reset by the arrow was caused due to an alignment offset being
        // added, we should skip any logic now since `flip()` has already done its
        // work.
        // https://github.com/floating-ui/floating-ui/issues/2549#issuecomment-1719601643
        if ((_middlewareData$arrow = middlewareData.arrow) != null && _middlewareData$arrow.alignmentOffset) {
          return {};
        }
        const side = getSide(placement);
        const initialSideAxis = getSideAxis(initialPlacement);
        const isBasePlacement = getSide(initialPlacement) === initialPlacement;
        const rtl = await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating));
        const fallbackPlacements = specifiedFallbackPlacements || (isBasePlacement || !flipAlignment ? [getOppositePlacement(initialPlacement)] : getExpandedPlacements(initialPlacement));
        const hasFallbackAxisSideDirection = fallbackAxisSideDirection !== 'none';
        if (!specifiedFallbackPlacements && hasFallbackAxisSideDirection) {
          fallbackPlacements.push(...getOppositeAxisPlacements(initialPlacement, flipAlignment, fallbackAxisSideDirection, rtl));
        }
        const placements = [initialPlacement, ...fallbackPlacements];
        const overflow = await platform.detectOverflow(state, detectOverflowOptions);
        const overflows = [];
        let overflowsData = ((_middlewareData$flip = middlewareData.flip) == null ? void 0 : _middlewareData$flip.overflows) || [];
        if (checkMainAxis) {
          overflows.push(overflow[side]);
        }
        if (checkCrossAxis) {
          const sides = getAlignmentSides(placement, rects, rtl);
          overflows.push(overflow[sides[0]], overflow[sides[1]]);
        }
        overflowsData = [...overflowsData, {
          placement,
          overflows
        }];

        // One or more sides is overflowing.
        if (!overflows.every(side => side <= 0)) {
          var _middlewareData$flip2, _overflowsData$filter;
          const nextIndex = (((_middlewareData$flip2 = middlewareData.flip) == null ? void 0 : _middlewareData$flip2.index) || 0) + 1;
          const nextPlacement = placements[nextIndex];
          if (nextPlacement) {
            const ignoreCrossAxisOverflow = checkCrossAxis === 'alignment' ? initialSideAxis !== getSideAxis(nextPlacement) : false;
            if (!ignoreCrossAxisOverflow ||
            // We leave the current main axis only if every placement on that axis
            // overflows the main axis.
            overflowsData.every(d => getSideAxis(d.placement) === initialSideAxis ? d.overflows[0] > 0 : true)) {
              // Try next placement and re-run the lifecycle.
              return {
                data: {
                  index: nextIndex,
                  overflows: overflowsData
                },
                reset: {
                  placement: nextPlacement
                }
              };
            }
          }

          // First, find the candidates that fit on the mainAxis side of overflow,
          // then find the placement that fits the best on the main crossAxis side.
          let resetPlacement = (_overflowsData$filter = overflowsData.filter(d => d.overflows[0] <= 0).sort((a, b) => a.overflows[1] - b.overflows[1])[0]) == null ? void 0 : _overflowsData$filter.placement;

          // Otherwise fallback.
          if (!resetPlacement) {
            switch (fallbackStrategy) {
              case 'bestFit':
                {
                  var _overflowsData$filter2;
                  const placement = (_overflowsData$filter2 = overflowsData.filter(d => {
                    if (hasFallbackAxisSideDirection) {
                      const currentSideAxis = getSideAxis(d.placement);
                      return currentSideAxis === initialSideAxis ||
                      // Create a bias to the `y` side axis due to horizontal
                      // reading directions favoring greater width.
                      currentSideAxis === 'y';
                    }
                    return true;
                  }).map(d => [d.placement, d.overflows.filter(overflow => overflow > 0).reduce((acc, overflow) => acc + overflow, 0)]).sort((a, b) => a[1] - b[1])[0]) == null ? void 0 : _overflowsData$filter2[0];
                  if (placement) {
                    resetPlacement = placement;
                  }
                  break;
                }
              case 'initialPlacement':
                resetPlacement = initialPlacement;
                break;
            }
          }
          if (placement !== resetPlacement) {
            return {
              reset: {
                placement: resetPlacement
              }
            };
          }
        }
        return {};
      }
    };
  };

  function getSideOffsets(overflow, rect) {
    return {
      top: overflow.top - rect.height,
      right: overflow.right - rect.width,
      bottom: overflow.bottom - rect.height,
      left: overflow.left - rect.width
    };
  }
  function isAnySideFullyClipped(overflow) {
    return sides.some(side => overflow[side] >= 0);
  }
  /**
   * Provides data to hide the floating element in applicable situations, such as
   * when it is not in the same clipping context as the reference element.
   * @see https://floating-ui.com/docs/hide
   */
  const hide = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      name: 'hide',
      options,
      async fn(state) {
        const {
          rects,
          platform
        } = state;
        const {
          strategy = 'referenceHidden',
          ...detectOverflowOptions
        } = evaluate(options, state);
        switch (strategy) {
          case 'referenceHidden':
            {
              const overflow = await platform.detectOverflow(state, {
                ...detectOverflowOptions,
                elementContext: 'reference'
              });
              const offsets = getSideOffsets(overflow, rects.reference);
              return {
                data: {
                  referenceHiddenOffsets: offsets,
                  referenceHidden: isAnySideFullyClipped(offsets)
                }
              };
            }
          case 'escaped':
            {
              const overflow = await platform.detectOverflow(state, {
                ...detectOverflowOptions,
                altBoundary: true
              });
              const offsets = getSideOffsets(overflow, rects.floating);
              return {
                data: {
                  escapedOffsets: offsets,
                  escaped: isAnySideFullyClipped(offsets)
                }
              };
            }
          default:
            {
              return {};
            }
        }
      }
    };
  };

  function getBoundingRect(rects) {
    const minX = min(...rects.map(rect => rect.left));
    const minY = min(...rects.map(rect => rect.top));
    const maxX = max(...rects.map(rect => rect.right));
    const maxY = max(...rects.map(rect => rect.bottom));
    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY
    };
  }
  function getRectsByLine(rects) {
    const sortedRects = rects.slice().sort((a, b) => a.y - b.y);
    const groups = [];
    let prevRect = null;
    for (let i = 0; i < sortedRects.length; i++) {
      const rect = sortedRects[i];
      if (!prevRect || rect.y - prevRect.y > prevRect.height / 2) {
        groups.push([rect]);
      } else {
        groups[groups.length - 1].push(rect);
      }
      prevRect = rect;
    }
    return groups.map(rect => rectToClientRect(getBoundingRect(rect)));
  }
  /**
   * Provides improved positioning for inline reference elements that can span
   * over multiple lines, such as hyperlinks or range selections.
   * @see https://floating-ui.com/docs/inline
   */
  const inline = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      name: 'inline',
      options,
      async fn(state) {
        const {
          placement,
          elements,
          rects,
          platform,
          strategy
        } = state;
        // A MouseEvent's client{X,Y} coords can be up to 2 pixels off a
        // ClientRect's bounds, despite the event listener being triggered. A
        // padding of 2 seems to handle this issue.
        const {
          padding = 2,
          x,
          y
        } = evaluate(options, state);
        const nativeClientRects = Array.from((await (platform.getClientRects == null ? void 0 : platform.getClientRects(elements.reference))) || []);
        const clientRects = getRectsByLine(nativeClientRects);
        const fallback = rectToClientRect(getBoundingRect(nativeClientRects));
        const paddingObject = getPaddingObject(padding);
        function getBoundingClientRect() {
          // There are two rects and they are disjoined.
          if (clientRects.length === 2 && clientRects[0].left > clientRects[1].right && x != null && y != null) {
            // Find the first rect in which the point is fully inside.
            return clientRects.find(rect => x > rect.left - paddingObject.left && x < rect.right + paddingObject.right && y > rect.top - paddingObject.top && y < rect.bottom + paddingObject.bottom) || fallback;
          }

          // There are 2 or more connected rects.
          if (clientRects.length >= 2) {
            if (getSideAxis(placement) === 'y') {
              const firstRect = clientRects[0];
              const lastRect = clientRects[clientRects.length - 1];
              const isTop = getSide(placement) === 'top';
              const top = firstRect.top;
              const bottom = lastRect.bottom;
              const left = isTop ? firstRect.left : lastRect.left;
              const right = isTop ? firstRect.right : lastRect.right;
              const width = right - left;
              const height = bottom - top;
              return {
                top,
                bottom,
                left,
                right,
                width,
                height,
                x: left,
                y: top
              };
            }
            const isLeftSide = getSide(placement) === 'left';
            const maxRight = max(...clientRects.map(rect => rect.right));
            const minLeft = min(...clientRects.map(rect => rect.left));
            const measureRects = clientRects.filter(rect => isLeftSide ? rect.left === minLeft : rect.right === maxRight);
            const top = measureRects[0].top;
            const bottom = measureRects[measureRects.length - 1].bottom;
            const left = minLeft;
            const right = maxRight;
            const width = right - left;
            const height = bottom - top;
            return {
              top,
              bottom,
              left,
              right,
              width,
              height,
              x: left,
              y: top
            };
          }
          return fallback;
        }
        const resetRects = await platform.getElementRects({
          reference: {
            getBoundingClientRect
          },
          floating: elements.floating,
          strategy
        });
        if (rects.reference.x !== resetRects.reference.x || rects.reference.y !== resetRects.reference.y || rects.reference.width !== resetRects.reference.width || rects.reference.height !== resetRects.reference.height) {
          return {
            reset: {
              rects: resetRects
            }
          };
        }
        return {};
      }
    };
  };

  const originSides = /*#__PURE__*/new Set(['left', 'top']);

  // For type backwards-compatibility, the `OffsetOptions` type was also
  // Derivable.

  async function convertValueToCoords(state, options) {
    const {
      placement,
      platform,
      elements
    } = state;
    const rtl = await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating));
    const side = getSide(placement);
    const alignment = getAlignment(placement);
    const isVertical = getSideAxis(placement) === 'y';
    const mainAxisMulti = originSides.has(side) ? -1 : 1;
    const crossAxisMulti = rtl && isVertical ? -1 : 1;
    const rawValue = evaluate(options, state);

    // eslint-disable-next-line prefer-const
    let {
      mainAxis,
      crossAxis,
      alignmentAxis
    } = typeof rawValue === 'number' ? {
      mainAxis: rawValue,
      crossAxis: 0,
      alignmentAxis: null
    } : {
      mainAxis: rawValue.mainAxis || 0,
      crossAxis: rawValue.crossAxis || 0,
      alignmentAxis: rawValue.alignmentAxis
    };
    if (alignment && typeof alignmentAxis === 'number') {
      crossAxis = alignment === 'end' ? alignmentAxis * -1 : alignmentAxis;
    }
    return isVertical ? {
      x: crossAxis * crossAxisMulti,
      y: mainAxis * mainAxisMulti
    } : {
      x: mainAxis * mainAxisMulti,
      y: crossAxis * crossAxisMulti
    };
  }

  /**
   * Modifies the placement by translating the floating element along the
   * specified axes.
   * A number (shorthand for `mainAxis` or distance), or an axes configuration
   * object may be passed.
   * @see https://floating-ui.com/docs/offset
   */
  const offset = function (options) {
    if (options === void 0) {
      options = 0;
    }
    return {
      name: 'offset',
      options,
      async fn(state) {
        var _middlewareData$offse, _middlewareData$arrow;
        const {
          x,
          y,
          placement,
          middlewareData
        } = state;
        const diffCoords = await convertValueToCoords(state, options);

        // If the placement is the same and the arrow caused an alignment offset
        // then we don't need to change the positioning coordinates.
        if (placement === ((_middlewareData$offse = middlewareData.offset) == null ? void 0 : _middlewareData$offse.placement) && (_middlewareData$arrow = middlewareData.arrow) != null && _middlewareData$arrow.alignmentOffset) {
          return {};
        }
        return {
          x: x + diffCoords.x,
          y: y + diffCoords.y,
          data: {
            ...diffCoords,
            placement
          }
        };
      }
    };
  };

  /**
   * Optimizes the visibility of the floating element by shifting it in order to
   * keep it in view when it will overflow the clipping boundary.
   * @see https://floating-ui.com/docs/shift
   */
  const shift = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      name: 'shift',
      options,
      async fn(state) {
        const {
          x,
          y,
          placement,
          platform
        } = state;
        const {
          mainAxis: checkMainAxis = true,
          crossAxis: checkCrossAxis = false,
          limiter = {
            fn: _ref => {
              let {
                x,
                y
              } = _ref;
              return {
                x,
                y
              };
            }
          },
          ...detectOverflowOptions
        } = evaluate(options, state);
        const coords = {
          x,
          y
        };
        const overflow = await platform.detectOverflow(state, detectOverflowOptions);
        const crossAxis = getSideAxis(getSide(placement));
        const mainAxis = getOppositeAxis(crossAxis);
        let mainAxisCoord = coords[mainAxis];
        let crossAxisCoord = coords[crossAxis];
        if (checkMainAxis) {
          const minSide = mainAxis === 'y' ? 'top' : 'left';
          const maxSide = mainAxis === 'y' ? 'bottom' : 'right';
          const min = mainAxisCoord + overflow[minSide];
          const max = mainAxisCoord - overflow[maxSide];
          mainAxisCoord = clamp(min, mainAxisCoord, max);
        }
        if (checkCrossAxis) {
          const minSide = crossAxis === 'y' ? 'top' : 'left';
          const maxSide = crossAxis === 'y' ? 'bottom' : 'right';
          const min = crossAxisCoord + overflow[minSide];
          const max = crossAxisCoord - overflow[maxSide];
          crossAxisCoord = clamp(min, crossAxisCoord, max);
        }
        const limitedCoords = limiter.fn({
          ...state,
          [mainAxis]: mainAxisCoord,
          [crossAxis]: crossAxisCoord
        });
        return {
          ...limitedCoords,
          data: {
            x: limitedCoords.x - x,
            y: limitedCoords.y - y,
            enabled: {
              [mainAxis]: checkMainAxis,
              [crossAxis]: checkCrossAxis
            }
          }
        };
      }
    };
  };
  /**
   * Built-in `limiter` that will stop `shift()` at a certain point.
   */
  const limitShift = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      options,
      fn(state) {
        const {
          x,
          y,
          placement,
          rects,
          middlewareData
        } = state;
        const {
          offset = 0,
          mainAxis: checkMainAxis = true,
          crossAxis: checkCrossAxis = true
        } = evaluate(options, state);
        const coords = {
          x,
          y
        };
        const crossAxis = getSideAxis(placement);
        const mainAxis = getOppositeAxis(crossAxis);
        let mainAxisCoord = coords[mainAxis];
        let crossAxisCoord = coords[crossAxis];
        const rawOffset = evaluate(offset, state);
        const computedOffset = typeof rawOffset === 'number' ? {
          mainAxis: rawOffset,
          crossAxis: 0
        } : {
          mainAxis: 0,
          crossAxis: 0,
          ...rawOffset
        };
        if (checkMainAxis) {
          const len = mainAxis === 'y' ? 'height' : 'width';
          const limitMin = rects.reference[mainAxis] - rects.floating[len] + computedOffset.mainAxis;
          const limitMax = rects.reference[mainAxis] + rects.reference[len] - computedOffset.mainAxis;
          if (mainAxisCoord < limitMin) {
            mainAxisCoord = limitMin;
          } else if (mainAxisCoord > limitMax) {
            mainAxisCoord = limitMax;
          }
        }
        if (checkCrossAxis) {
          var _middlewareData$offse, _middlewareData$offse2;
          const len = mainAxis === 'y' ? 'width' : 'height';
          const isOriginSide = originSides.has(getSide(placement));
          const limitMin = rects.reference[crossAxis] - rects.floating[len] + (isOriginSide ? ((_middlewareData$offse = middlewareData.offset) == null ? void 0 : _middlewareData$offse[crossAxis]) || 0 : 0) + (isOriginSide ? 0 : computedOffset.crossAxis);
          const limitMax = rects.reference[crossAxis] + rects.reference[len] + (isOriginSide ? 0 : ((_middlewareData$offse2 = middlewareData.offset) == null ? void 0 : _middlewareData$offse2[crossAxis]) || 0) - (isOriginSide ? computedOffset.crossAxis : 0);
          if (crossAxisCoord < limitMin) {
            crossAxisCoord = limitMin;
          } else if (crossAxisCoord > limitMax) {
            crossAxisCoord = limitMax;
          }
        }
        return {
          [mainAxis]: mainAxisCoord,
          [crossAxis]: crossAxisCoord
        };
      }
    };
  };

  /**
   * Provides data that allows you to change the size of the floating element —
   * for instance, prevent it from overflowing the clipping boundary or match the
   * width of the reference element.
   * @see https://floating-ui.com/docs/size
   */
  const size = function (options) {
    if (options === void 0) {
      options = {};
    }
    return {
      name: 'size',
      options,
      async fn(state) {
        var _state$middlewareData, _state$middlewareData2;
        const {
          placement,
          rects,
          platform,
          elements
        } = state;
        const {
          apply = () => {},
          ...detectOverflowOptions
        } = evaluate(options, state);
        const overflow = await platform.detectOverflow(state, detectOverflowOptions);
        const side = getSide(placement);
        const alignment = getAlignment(placement);
        const isYAxis = getSideAxis(placement) === 'y';
        const {
          width,
          height
        } = rects.floating;
        let heightSide;
        let widthSide;
        if (side === 'top' || side === 'bottom') {
          heightSide = side;
          widthSide = alignment === ((await (platform.isRTL == null ? void 0 : platform.isRTL(elements.floating))) ? 'start' : 'end') ? 'left' : 'right';
        } else {
          widthSide = side;
          heightSide = alignment === 'end' ? 'top' : 'bottom';
        }
        const maximumClippingHeight = height - overflow.top - overflow.bottom;
        const maximumClippingWidth = width - overflow.left - overflow.right;
        const overflowAvailableHeight = min(height - overflow[heightSide], maximumClippingHeight);
        const overflowAvailableWidth = min(width - overflow[widthSide], maximumClippingWidth);
        const noShift = !state.middlewareData.shift;
        let availableHeight = overflowAvailableHeight;
        let availableWidth = overflowAvailableWidth;
        if ((_state$middlewareData = state.middlewareData.shift) != null && _state$middlewareData.enabled.x) {
          availableWidth = maximumClippingWidth;
        }
        if ((_state$middlewareData2 = state.middlewareData.shift) != null && _state$middlewareData2.enabled.y) {
          availableHeight = maximumClippingHeight;
        }
        if (noShift && !alignment) {
          const xMin = max(overflow.left, 0);
          const xMax = max(overflow.right, 0);
          const yMin = max(overflow.top, 0);
          const yMax = max(overflow.bottom, 0);
          if (isYAxis) {
            availableWidth = width - 2 * (xMin !== 0 || xMax !== 0 ? xMin + xMax : max(overflow.left, overflow.right));
          } else {
            availableHeight = height - 2 * (yMin !== 0 || yMax !== 0 ? yMin + yMax : max(overflow.top, overflow.bottom));
          }
        }
        await apply({
          ...state,
          availableWidth,
          availableHeight
        });
        const nextDimensions = await platform.getDimensions(elements.floating);
        if (width !== nextDimensions.width || height !== nextDimensions.height) {
          return {
            reset: {
              rects: true
            }
          };
        }
        return {};
      }
    };
  };

  exports.arrow = arrow;
  exports.autoPlacement = autoPlacement;
  exports.computePosition = computePosition;
  exports.detectOverflow = detectOverflow;
  exports.flip = flip;
  exports.hide = hide;
  exports.inline = inline;
  exports.limitShift = limitShift;
  exports.offset = offset;
  exports.rectToClientRect = rectToClientRect;
  exports.shift = shift;
  exports.size = size;

}));

// components/floatingui/floating_ui_dom.js
// @floating-ui/dom 1.7.6, dist/floating-ui.dom.umd.js, the version @base-ui/react
// 1.6.0 resolves at the pin in plans/UPSTREAM.md.
(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined' ? factory(exports, require('@floating-ui/core')) :
  typeof define === 'function' && define.amd ? define(['exports', '@floating-ui/core'], factory) :
  (global = typeof globalThis !== 'undefined' ? globalThis : global || self, factory(global.FloatingUIDOM = {}, global.FloatingUICore));
})(this, (function (exports, core) { 'use strict';

  /**
   * Custom positioning reference element.
   * @see https://floating-ui.com/docs/virtual-elements
   */

  const min = Math.min;
  const max = Math.max;
  const round = Math.round;
  const floor = Math.floor;
  const createCoords = v => ({
    x: v,
    y: v
  });

  function hasWindow() {
    return typeof window !== 'undefined';
  }
  function getNodeName(node) {
    if (isNode(node)) {
      return (node.nodeName || '').toLowerCase();
    }
    // Mocked nodes in testing environments may not be instances of Node. By
    // returning `#document` an infinite loop won't occur.
    // https://github.com/floating-ui/floating-ui/issues/2317
    return '#document';
  }
  function getWindow(node) {
    var _node$ownerDocument;
    return (node == null || (_node$ownerDocument = node.ownerDocument) == null ? void 0 : _node$ownerDocument.defaultView) || window;
  }
  function getDocumentElement(node) {
    var _ref;
    return (_ref = (isNode(node) ? node.ownerDocument : node.document) || window.document) == null ? void 0 : _ref.documentElement;
  }
  function isNode(value) {
    if (!hasWindow()) {
      return false;
    }
    return value instanceof Node || value instanceof getWindow(value).Node;
  }
  function isElement(value) {
    if (!hasWindow()) {
      return false;
    }
    return value instanceof Element || value instanceof getWindow(value).Element;
  }
  function isHTMLElement(value) {
    if (!hasWindow()) {
      return false;
    }
    return value instanceof HTMLElement || value instanceof getWindow(value).HTMLElement;
  }
  function isShadowRoot(value) {
    if (!hasWindow() || typeof ShadowRoot === 'undefined') {
      return false;
    }
    return value instanceof ShadowRoot || value instanceof getWindow(value).ShadowRoot;
  }
  function isOverflowElement(element) {
    const {
      overflow,
      overflowX,
      overflowY,
      display
    } = getComputedStyle$1(element);
    return /auto|scroll|overlay|hidden|clip/.test(overflow + overflowY + overflowX) && display !== 'inline' && display !== 'contents';
  }
  function isTableElement(element) {
    return /^(table|td|th)$/.test(getNodeName(element));
  }
  function isTopLayer(element) {
    try {
      if (element.matches(':popover-open')) {
        return true;
      }
    } catch (_e) {
      // no-op
    }
    try {
      return element.matches(':modal');
    } catch (_e) {
      return false;
    }
  }
  const willChangeRe = /transform|translate|scale|rotate|perspective|filter/;
  const containRe = /paint|layout|strict|content/;
  const isNotNone = value => !!value && value !== 'none';
  let isWebKitValue;
  function isContainingBlock(elementOrCss) {
    const css = isElement(elementOrCss) ? getComputedStyle$1(elementOrCss) : elementOrCss;

    // https://developer.mozilla.org/en-US/docs/Web/CSS/Containing_block#identifying_the_containing_block
    // https://drafts.csswg.org/css-transforms-2/#individual-transforms
    return isNotNone(css.transform) || isNotNone(css.translate) || isNotNone(css.scale) || isNotNone(css.rotate) || isNotNone(css.perspective) || !isWebKit() && (isNotNone(css.backdropFilter) || isNotNone(css.filter)) || willChangeRe.test(css.willChange || '') || containRe.test(css.contain || '');
  }
  function getContainingBlock(element) {
    let currentNode = getParentNode(element);
    while (isHTMLElement(currentNode) && !isLastTraversableNode(currentNode)) {
      if (isContainingBlock(currentNode)) {
        return currentNode;
      } else if (isTopLayer(currentNode)) {
        return null;
      }
      currentNode = getParentNode(currentNode);
    }
    return null;
  }
  function isWebKit() {
    if (isWebKitValue == null) {
      isWebKitValue = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('-webkit-backdrop-filter', 'none');
    }
    return isWebKitValue;
  }
  function isLastTraversableNode(node) {
    return /^(html|body|#document)$/.test(getNodeName(node));
  }
  function getComputedStyle$1(element) {
    return getWindow(element).getComputedStyle(element);
  }
  function getNodeScroll(element) {
    if (isElement(element)) {
      return {
        scrollLeft: element.scrollLeft,
        scrollTop: element.scrollTop
      };
    }
    return {
      scrollLeft: element.scrollX,
      scrollTop: element.scrollY
    };
  }
  function getParentNode(node) {
    if (getNodeName(node) === 'html') {
      return node;
    }
    const result =
    // Step into the shadow DOM of the parent of a slotted node.
    node.assignedSlot ||
    // DOM Element detected.
    node.parentNode ||
    // ShadowRoot detected.
    isShadowRoot(node) && node.host ||
    // Fallback.
    getDocumentElement(node);
    return isShadowRoot(result) ? result.host : result;
  }
  function getNearestOverflowAncestor(node) {
    const parentNode = getParentNode(node);
    if (isLastTraversableNode(parentNode)) {
      return node.ownerDocument ? node.ownerDocument.body : node.body;
    }
    if (isHTMLElement(parentNode) && isOverflowElement(parentNode)) {
      return parentNode;
    }
    return getNearestOverflowAncestor(parentNode);
  }
  function getOverflowAncestors(node, list, traverseIframes) {
    var _node$ownerDocument2;
    if (list === void 0) {
      list = [];
    }
    if (traverseIframes === void 0) {
      traverseIframes = true;
    }
    const scrollableAncestor = getNearestOverflowAncestor(node);
    const isBody = scrollableAncestor === ((_node$ownerDocument2 = node.ownerDocument) == null ? void 0 : _node$ownerDocument2.body);
    const win = getWindow(scrollableAncestor);
    if (isBody) {
      const frameElement = getFrameElement(win);
      return list.concat(win, win.visualViewport || [], isOverflowElement(scrollableAncestor) ? scrollableAncestor : [], frameElement && traverseIframes ? getOverflowAncestors(frameElement) : []);
    } else {
      return list.concat(scrollableAncestor, getOverflowAncestors(scrollableAncestor, [], traverseIframes));
    }
  }
  function getFrameElement(win) {
    return win.parent && Object.getPrototypeOf(win.parent) ? win.frameElement : null;
  }

  function getCssDimensions(element) {
    const css = getComputedStyle$1(element);
    // In testing environments, the `width` and `height` properties are empty
    // strings for SVG elements, returning NaN. Fallback to `0` in this case.
    let width = parseFloat(css.width) || 0;
    let height = parseFloat(css.height) || 0;
    const hasOffset = isHTMLElement(element);
    const offsetWidth = hasOffset ? element.offsetWidth : width;
    const offsetHeight = hasOffset ? element.offsetHeight : height;
    const shouldFallback = round(width) !== offsetWidth || round(height) !== offsetHeight;
    if (shouldFallback) {
      width = offsetWidth;
      height = offsetHeight;
    }
    return {
      width,
      height,
      $: shouldFallback
    };
  }

  function unwrapElement(element) {
    return !isElement(element) ? element.contextElement : element;
  }

  function getScale(element) {
    const domElement = unwrapElement(element);
    if (!isHTMLElement(domElement)) {
      return createCoords(1);
    }
    const rect = domElement.getBoundingClientRect();
    const {
      width,
      height,
      $
    } = getCssDimensions(domElement);
    let x = ($ ? round(rect.width) : rect.width) / width;
    let y = ($ ? round(rect.height) : rect.height) / height;

    // 0, NaN, or Infinity should always fallback to 1.

    if (!x || !Number.isFinite(x)) {
      x = 1;
    }
    if (!y || !Number.isFinite(y)) {
      y = 1;
    }
    return {
      x,
      y
    };
  }

  const noOffsets = /*#__PURE__*/createCoords(0);
  function getVisualOffsets(element) {
    const win = getWindow(element);
    if (!isWebKit() || !win.visualViewport) {
      return noOffsets;
    }
    return {
      x: win.visualViewport.offsetLeft,
      y: win.visualViewport.offsetTop
    };
  }
  function shouldAddVisualOffsets(element, isFixed, floatingOffsetParent) {
    if (isFixed === void 0) {
      isFixed = false;
    }
    if (!floatingOffsetParent || isFixed && floatingOffsetParent !== getWindow(element)) {
      return false;
    }
    return isFixed;
  }

  function getBoundingClientRect(element, includeScale, isFixedStrategy, offsetParent) {
    if (includeScale === void 0) {
      includeScale = false;
    }
    if (isFixedStrategy === void 0) {
      isFixedStrategy = false;
    }
    const clientRect = element.getBoundingClientRect();
    const domElement = unwrapElement(element);
    let scale = createCoords(1);
    if (includeScale) {
      if (offsetParent) {
        if (isElement(offsetParent)) {
          scale = getScale(offsetParent);
        }
      } else {
        scale = getScale(element);
      }
    }
    const visualOffsets = shouldAddVisualOffsets(domElement, isFixedStrategy, offsetParent) ? getVisualOffsets(domElement) : createCoords(0);
    let x = (clientRect.left + visualOffsets.x) / scale.x;
    let y = (clientRect.top + visualOffsets.y) / scale.y;
    let width = clientRect.width / scale.x;
    let height = clientRect.height / scale.y;
    if (domElement) {
      const win = getWindow(domElement);
      const offsetWin = offsetParent && isElement(offsetParent) ? getWindow(offsetParent) : offsetParent;
      let currentWin = win;
      let currentIFrame = getFrameElement(currentWin);
      while (currentIFrame && offsetParent && offsetWin !== currentWin) {
        const iframeScale = getScale(currentIFrame);
        const iframeRect = currentIFrame.getBoundingClientRect();
        const css = getComputedStyle$1(currentIFrame);
        const left = iframeRect.left + (currentIFrame.clientLeft + parseFloat(css.paddingLeft)) * iframeScale.x;
        const top = iframeRect.top + (currentIFrame.clientTop + parseFloat(css.paddingTop)) * iframeScale.y;
        x *= iframeScale.x;
        y *= iframeScale.y;
        width *= iframeScale.x;
        height *= iframeScale.y;
        x += left;
        y += top;
        currentWin = getWindow(currentIFrame);
        currentIFrame = getFrameElement(currentWin);
      }
    }
    return core.rectToClientRect({
      width,
      height,
      x,
      y
    });
  }

  // If <html> has a CSS width greater than the viewport, then this will be
  // incorrect for RTL.
  function getWindowScrollBarX(element, rect) {
    const leftScroll = getNodeScroll(element).scrollLeft;
    if (!rect) {
      return getBoundingClientRect(getDocumentElement(element)).left + leftScroll;
    }
    return rect.left + leftScroll;
  }

  function getHTMLOffset(documentElement, scroll) {
    const htmlRect = documentElement.getBoundingClientRect();
    const x = htmlRect.left + scroll.scrollLeft - getWindowScrollBarX(documentElement, htmlRect);
    const y = htmlRect.top + scroll.scrollTop;
    return {
      x,
      y
    };
  }

  function convertOffsetParentRelativeRectToViewportRelativeRect(_ref) {
    let {
      elements,
      rect,
      offsetParent,
      strategy
    } = _ref;
    const isFixed = strategy === 'fixed';
    const documentElement = getDocumentElement(offsetParent);
    const topLayer = elements ? isTopLayer(elements.floating) : false;
    if (offsetParent === documentElement || topLayer && isFixed) {
      return rect;
    }
    let scroll = {
      scrollLeft: 0,
      scrollTop: 0
    };
    let scale = createCoords(1);
    const offsets = createCoords(0);
    const isOffsetParentAnElement = isHTMLElement(offsetParent);
    if (isOffsetParentAnElement || !isOffsetParentAnElement && !isFixed) {
      if (getNodeName(offsetParent) !== 'body' || isOverflowElement(documentElement)) {
        scroll = getNodeScroll(offsetParent);
      }
      if (isOffsetParentAnElement) {
        const offsetRect = getBoundingClientRect(offsetParent);
        scale = getScale(offsetParent);
        offsets.x = offsetRect.x + offsetParent.clientLeft;
        offsets.y = offsetRect.y + offsetParent.clientTop;
      }
    }
    const htmlOffset = documentElement && !isOffsetParentAnElement && !isFixed ? getHTMLOffset(documentElement, scroll) : createCoords(0);
    return {
      width: rect.width * scale.x,
      height: rect.height * scale.y,
      x: rect.x * scale.x - scroll.scrollLeft * scale.x + offsets.x + htmlOffset.x,
      y: rect.y * scale.y - scroll.scrollTop * scale.y + offsets.y + htmlOffset.y
    };
  }

  function getClientRects(element) {
    return Array.from(element.getClientRects());
  }

  // Gets the entire size of the scrollable document area, even extending outside
  // of the `<html>` and `<body>` rect bounds if horizontally scrollable.
  function getDocumentRect(element) {
    const html = getDocumentElement(element);
    const scroll = getNodeScroll(element);
    const body = element.ownerDocument.body;
    const width = max(html.scrollWidth, html.clientWidth, body.scrollWidth, body.clientWidth);
    const height = max(html.scrollHeight, html.clientHeight, body.scrollHeight, body.clientHeight);
    let x = -scroll.scrollLeft + getWindowScrollBarX(element);
    const y = -scroll.scrollTop;
    if (getComputedStyle$1(body).direction === 'rtl') {
      x += max(html.clientWidth, body.clientWidth) - width;
    }
    return {
      width,
      height,
      x,
      y
    };
  }

  // Safety check: ensure the scrollbar space is reasonable in case this
  // calculation is affected by unusual styles.
  // Most scrollbars leave 15-18px of space.
  const SCROLLBAR_MAX = 25;
  function getViewportRect(element, strategy) {
    const win = getWindow(element);
    const html = getDocumentElement(element);
    const visualViewport = win.visualViewport;
    let width = html.clientWidth;
    let height = html.clientHeight;
    let x = 0;
    let y = 0;
    if (visualViewport) {
      width = visualViewport.width;
      height = visualViewport.height;
      const visualViewportBased = isWebKit();
      if (!visualViewportBased || visualViewportBased && strategy === 'fixed') {
        x = visualViewport.offsetLeft;
        y = visualViewport.offsetTop;
      }
    }
    const windowScrollbarX = getWindowScrollBarX(html);
    // <html> `overflow: hidden` + `scrollbar-gutter: stable` reduces the
    // visual width of the <html> but this is not considered in the size
    // of `html.clientWidth`.
    if (windowScrollbarX <= 0) {
      const doc = html.ownerDocument;
      const body = doc.body;
      const bodyStyles = getComputedStyle(body);
      const bodyMarginInline = doc.compatMode === 'CSS1Compat' ? parseFloat(bodyStyles.marginLeft) + parseFloat(bodyStyles.marginRight) || 0 : 0;
      const clippingStableScrollbarWidth = Math.abs(html.clientWidth - body.clientWidth - bodyMarginInline);
      if (clippingStableScrollbarWidth <= SCROLLBAR_MAX) {
        width -= clippingStableScrollbarWidth;
      }
    } else if (windowScrollbarX <= SCROLLBAR_MAX) {
      // If the <body> scrollbar is on the left, the width needs to be extended
      // by the scrollbar amount so there isn't extra space on the right.
      width += windowScrollbarX;
    }
    return {
      width,
      height,
      x,
      y
    };
  }

  // Returns the inner client rect, subtracting scrollbars if present.
  function getInnerBoundingClientRect(element, strategy) {
    const clientRect = getBoundingClientRect(element, true, strategy === 'fixed');
    const top = clientRect.top + element.clientTop;
    const left = clientRect.left + element.clientLeft;
    const scale = isHTMLElement(element) ? getScale(element) : createCoords(1);
    const width = element.clientWidth * scale.x;
    const height = element.clientHeight * scale.y;
    const x = left * scale.x;
    const y = top * scale.y;
    return {
      width,
      height,
      x,
      y
    };
  }
  function getClientRectFromClippingAncestor(element, clippingAncestor, strategy) {
    let rect;
    if (clippingAncestor === 'viewport') {
      rect = getViewportRect(element, strategy);
    } else if (clippingAncestor === 'document') {
      rect = getDocumentRect(getDocumentElement(element));
    } else if (isElement(clippingAncestor)) {
      rect = getInnerBoundingClientRect(clippingAncestor, strategy);
    } else {
      const visualOffsets = getVisualOffsets(element);
      rect = {
        x: clippingAncestor.x - visualOffsets.x,
        y: clippingAncestor.y - visualOffsets.y,
        width: clippingAncestor.width,
        height: clippingAncestor.height
      };
    }
    return core.rectToClientRect(rect);
  }
  function hasFixedPositionAncestor(element, stopNode) {
    const parentNode = getParentNode(element);
    if (parentNode === stopNode || !isElement(parentNode) || isLastTraversableNode(parentNode)) {
      return false;
    }
    return getComputedStyle$1(parentNode).position === 'fixed' || hasFixedPositionAncestor(parentNode, stopNode);
  }

  // A "clipping ancestor" is an `overflow` element with the characteristic of
  // clipping (or hiding) child elements. This returns all clipping ancestors
  // of the given element up the tree.
  function getClippingElementAncestors(element, cache) {
    const cachedResult = cache.get(element);
    if (cachedResult) {
      return cachedResult;
    }
    let result = getOverflowAncestors(element, [], false).filter(el => isElement(el) && getNodeName(el) !== 'body');
    let currentContainingBlockComputedStyle = null;
    const elementIsFixed = getComputedStyle$1(element).position === 'fixed';
    let currentNode = elementIsFixed ? getParentNode(element) : element;

    // https://developer.mozilla.org/en-US/docs/Web/CSS/Containing_block#identifying_the_containing_block
    while (isElement(currentNode) && !isLastTraversableNode(currentNode)) {
      const computedStyle = getComputedStyle$1(currentNode);
      const currentNodeIsContaining = isContainingBlock(currentNode);
      if (!currentNodeIsContaining && computedStyle.position === 'fixed') {
        currentContainingBlockComputedStyle = null;
      }
      const shouldDropCurrentNode = elementIsFixed ? !currentNodeIsContaining && !currentContainingBlockComputedStyle : !currentNodeIsContaining && computedStyle.position === 'static' && !!currentContainingBlockComputedStyle && (currentContainingBlockComputedStyle.position === 'absolute' || currentContainingBlockComputedStyle.position === 'fixed') || isOverflowElement(currentNode) && !currentNodeIsContaining && hasFixedPositionAncestor(element, currentNode);
      if (shouldDropCurrentNode) {
        // Drop non-containing blocks.
        result = result.filter(ancestor => ancestor !== currentNode);
      } else {
        // Record last containing block for next iteration.
        currentContainingBlockComputedStyle = computedStyle;
      }
      currentNode = getParentNode(currentNode);
    }
    cache.set(element, result);
    return result;
  }

  // Gets the maximum area that the element is visible in due to any number of
  // clipping ancestors.
  function getClippingRect(_ref) {
    let {
      element,
      boundary,
      rootBoundary,
      strategy
    } = _ref;
    const elementClippingAncestors = boundary === 'clippingAncestors' ? isTopLayer(element) ? [] : getClippingElementAncestors(element, this._c) : [].concat(boundary);
    const clippingAncestors = [...elementClippingAncestors, rootBoundary];
    const firstRect = getClientRectFromClippingAncestor(element, clippingAncestors[0], strategy);
    let top = firstRect.top;
    let right = firstRect.right;
    let bottom = firstRect.bottom;
    let left = firstRect.left;
    for (let i = 1; i < clippingAncestors.length; i++) {
      const rect = getClientRectFromClippingAncestor(element, clippingAncestors[i], strategy);
      top = max(rect.top, top);
      right = min(rect.right, right);
      bottom = min(rect.bottom, bottom);
      left = max(rect.left, left);
    }
    return {
      width: right - left,
      height: bottom - top,
      x: left,
      y: top
    };
  }

  function getDimensions(element) {
    const {
      width,
      height
    } = getCssDimensions(element);
    return {
      width,
      height
    };
  }

  function getRectRelativeToOffsetParent(element, offsetParent, strategy) {
    const isOffsetParentAnElement = isHTMLElement(offsetParent);
    const documentElement = getDocumentElement(offsetParent);
    const isFixed = strategy === 'fixed';
    const rect = getBoundingClientRect(element, true, isFixed, offsetParent);
    let scroll = {
      scrollLeft: 0,
      scrollTop: 0
    };
    const offsets = createCoords(0);

    // If the <body> scrollbar appears on the left (e.g. RTL systems). Use
    // Firefox with layout.scrollbar.side = 3 in about:config to test this.
    function setLeftRTLScrollbarOffset() {
      offsets.x = getWindowScrollBarX(documentElement);
    }
    if (isOffsetParentAnElement || !isOffsetParentAnElement && !isFixed) {
      if (getNodeName(offsetParent) !== 'body' || isOverflowElement(documentElement)) {
        scroll = getNodeScroll(offsetParent);
      }
      if (isOffsetParentAnElement) {
        const offsetRect = getBoundingClientRect(offsetParent, true, isFixed, offsetParent);
        offsets.x = offsetRect.x + offsetParent.clientLeft;
        offsets.y = offsetRect.y + offsetParent.clientTop;
      } else if (documentElement) {
        setLeftRTLScrollbarOffset();
      }
    }
    if (isFixed && !isOffsetParentAnElement && documentElement) {
      setLeftRTLScrollbarOffset();
    }
    const htmlOffset = documentElement && !isOffsetParentAnElement && !isFixed ? getHTMLOffset(documentElement, scroll) : createCoords(0);
    const x = rect.left + scroll.scrollLeft - offsets.x - htmlOffset.x;
    const y = rect.top + scroll.scrollTop - offsets.y - htmlOffset.y;
    return {
      x,
      y,
      width: rect.width,
      height: rect.height
    };
  }

  function isStaticPositioned(element) {
    return getComputedStyle$1(element).position === 'static';
  }

  function getTrueOffsetParent(element, polyfill) {
    if (!isHTMLElement(element) || getComputedStyle$1(element).position === 'fixed') {
      return null;
    }
    if (polyfill) {
      return polyfill(element);
    }
    let rawOffsetParent = element.offsetParent;

    // Firefox returns the <html> element as the offsetParent if it's non-static,
    // while Chrome and Safari return the <body> element. The <body> element must
    // be used to perform the correct calculations even if the <html> element is
    // non-static.
    if (getDocumentElement(element) === rawOffsetParent) {
      rawOffsetParent = rawOffsetParent.ownerDocument.body;
    }
    return rawOffsetParent;
  }

  // Gets the closest ancestor positioned element. Handles some edge cases,
  // such as table ancestors and cross browser bugs.
  function getOffsetParent(element, polyfill) {
    const win = getWindow(element);
    if (isTopLayer(element)) {
      return win;
    }
    if (!isHTMLElement(element)) {
      let svgOffsetParent = getParentNode(element);
      while (svgOffsetParent && !isLastTraversableNode(svgOffsetParent)) {
        if (isElement(svgOffsetParent) && !isStaticPositioned(svgOffsetParent)) {
          return svgOffsetParent;
        }
        svgOffsetParent = getParentNode(svgOffsetParent);
      }
      return win;
    }
    let offsetParent = getTrueOffsetParent(element, polyfill);
    while (offsetParent && isTableElement(offsetParent) && isStaticPositioned(offsetParent)) {
      offsetParent = getTrueOffsetParent(offsetParent, polyfill);
    }
    if (offsetParent && isLastTraversableNode(offsetParent) && isStaticPositioned(offsetParent) && !isContainingBlock(offsetParent)) {
      return win;
    }
    return offsetParent || getContainingBlock(element) || win;
  }

  const getElementRects = async function (data) {
    const getOffsetParentFn = this.getOffsetParent || getOffsetParent;
    const getDimensionsFn = this.getDimensions;
    const floatingDimensions = await getDimensionsFn(data.floating);
    return {
      reference: getRectRelativeToOffsetParent(data.reference, await getOffsetParentFn(data.floating), data.strategy),
      floating: {
        x: 0,
        y: 0,
        width: floatingDimensions.width,
        height: floatingDimensions.height
      }
    };
  };

  function isRTL(element) {
    return getComputedStyle$1(element).direction === 'rtl';
  }

  const platform = {
    convertOffsetParentRelativeRectToViewportRelativeRect,
    getDocumentElement,
    getClippingRect,
    getOffsetParent,
    getElementRects,
    getClientRects,
    getDimensions,
    getScale,
    isElement,
    isRTL
  };

  function rectsAreEqual(a, b) {
    return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  }

  // https://samthor.au/2021/observing-dom/
  function observeMove(element, onMove) {
    let io = null;
    let timeoutId;
    const root = getDocumentElement(element);
    function cleanup() {
      var _io;
      clearTimeout(timeoutId);
      (_io = io) == null || _io.disconnect();
      io = null;
    }
    function refresh(skip, threshold) {
      if (skip === void 0) {
        skip = false;
      }
      if (threshold === void 0) {
        threshold = 1;
      }
      cleanup();
      const elementRectForRootMargin = element.getBoundingClientRect();
      const {
        left,
        top,
        width,
        height
      } = elementRectForRootMargin;
      if (!skip) {
        onMove();
      }
      if (!width || !height) {
        return;
      }
      const insetTop = floor(top);
      const insetRight = floor(root.clientWidth - (left + width));
      const insetBottom = floor(root.clientHeight - (top + height));
      const insetLeft = floor(left);
      const rootMargin = -insetTop + "px " + -insetRight + "px " + -insetBottom + "px " + -insetLeft + "px";
      const options = {
        rootMargin,
        threshold: max(0, min(1, threshold)) || 1
      };
      let isFirstUpdate = true;
      function handleObserve(entries) {
        const ratio = entries[0].intersectionRatio;
        if (ratio !== threshold) {
          if (!isFirstUpdate) {
            return refresh();
          }
          if (!ratio) {
            // If the reference is clipped, the ratio is 0. Throttle the refresh
            // to prevent an infinite loop of updates.
            timeoutId = setTimeout(() => {
              refresh(false, 1e-7);
            }, 1000);
          } else {
            refresh(false, ratio);
          }
        }
        if (ratio === 1 && !rectsAreEqual(elementRectForRootMargin, element.getBoundingClientRect())) {
          // It's possible that even though the ratio is reported as 1, the
          // element is not actually fully within the IntersectionObserver's root
          // area anymore. This can happen under performance constraints. This may
          // be a bug in the browser's IntersectionObserver implementation. To
          // work around this, we compare the element's bounding rect now with
          // what it was at the time we created the IntersectionObserver. If they
          // are not equal then the element moved, so we refresh.
          refresh();
        }
        isFirstUpdate = false;
      }

      // Older browsers don't support a `document` as the root and will throw an
      // error.
      try {
        io = new IntersectionObserver(handleObserve, {
          ...options,
          // Handle <iframe>s
          root: root.ownerDocument
        });
      } catch (_e) {
        io = new IntersectionObserver(handleObserve, options);
      }
      io.observe(element);
    }
    refresh(true);
    return cleanup;
  }

  /**
   * Automatically updates the position of the floating element when necessary.
   * Should only be called when the floating element is mounted on the DOM or
   * visible on the screen.
   * @returns cleanup function that should be invoked when the floating element is
   * removed from the DOM or hidden from the screen.
   * @see https://floating-ui.com/docs/autoUpdate
   */
  function autoUpdate(reference, floating, update, options) {
    if (options === void 0) {
      options = {};
    }
    const {
      ancestorScroll = true,
      ancestorResize = true,
      elementResize = typeof ResizeObserver === 'function',
      layoutShift = typeof IntersectionObserver === 'function',
      animationFrame = false
    } = options;
    const referenceEl = unwrapElement(reference);
    const ancestors = ancestorScroll || ancestorResize ? [...(referenceEl ? getOverflowAncestors(referenceEl) : []), ...(floating ? getOverflowAncestors(floating) : [])] : [];
    ancestors.forEach(ancestor => {
      ancestorScroll && ancestor.addEventListener('scroll', update, {
        passive: true
      });
      ancestorResize && ancestor.addEventListener('resize', update);
    });
    const cleanupIo = referenceEl && layoutShift ? observeMove(referenceEl, update) : null;
    let reobserveFrame = -1;
    let resizeObserver = null;
    if (elementResize) {
      resizeObserver = new ResizeObserver(_ref => {
        let [firstEntry] = _ref;
        if (firstEntry && firstEntry.target === referenceEl && resizeObserver && floating) {
          // Prevent update loops when using the `size` middleware.
          // https://github.com/floating-ui/floating-ui/issues/1740
          resizeObserver.unobserve(floating);
          cancelAnimationFrame(reobserveFrame);
          reobserveFrame = requestAnimationFrame(() => {
            var _resizeObserver;
            (_resizeObserver = resizeObserver) == null || _resizeObserver.observe(floating);
          });
        }
        update();
      });
      if (referenceEl && !animationFrame) {
        resizeObserver.observe(referenceEl);
      }
      if (floating) {
        resizeObserver.observe(floating);
      }
    }
    let frameId;
    let prevRefRect = animationFrame ? getBoundingClientRect(reference) : null;
    if (animationFrame) {
      frameLoop();
    }
    function frameLoop() {
      const nextRefRect = getBoundingClientRect(reference);
      if (prevRefRect && !rectsAreEqual(prevRefRect, nextRefRect)) {
        update();
      }
      prevRefRect = nextRefRect;
      frameId = requestAnimationFrame(frameLoop);
    }
    update();
    return () => {
      var _resizeObserver2;
      ancestors.forEach(ancestor => {
        ancestorScroll && ancestor.removeEventListener('scroll', update);
        ancestorResize && ancestor.removeEventListener('resize', update);
      });
      cleanupIo == null || cleanupIo();
      (_resizeObserver2 = resizeObserver) == null || _resizeObserver2.disconnect();
      resizeObserver = null;
      if (animationFrame) {
        cancelAnimationFrame(frameId);
      }
    };
  }

  /**
   * Resolves with an object of overflow side offsets that determine how much the
   * element is overflowing a given clipping boundary on each side.
   * - positive = overflowing the boundary by that number of pixels
   * - negative = how many pixels left before it will overflow
   * - 0 = lies flush with the boundary
   * @see https://floating-ui.com/docs/detectOverflow
   */
  const detectOverflow = core.detectOverflow;

  /**
   * Modifies the placement by translating the floating element along the
   * specified axes.
   * A number (shorthand for `mainAxis` or distance), or an axes configuration
   * object may be passed.
   * @see https://floating-ui.com/docs/offset
   */
  const offset = core.offset;

  /**
   * Optimizes the visibility of the floating element by choosing the placement
   * that has the most space available automatically, without needing to specify a
   * preferred placement. Alternative to `flip`.
   * @see https://floating-ui.com/docs/autoPlacement
   */
  const autoPlacement = core.autoPlacement;

  /**
   * Optimizes the visibility of the floating element by shifting it in order to
   * keep it in view when it will overflow the clipping boundary.
   * @see https://floating-ui.com/docs/shift
   */
  const shift = core.shift;

  /**
   * Optimizes the visibility of the floating element by flipping the `placement`
   * in order to keep it in view when the preferred placement(s) will overflow the
   * clipping boundary. Alternative to `autoPlacement`.
   * @see https://floating-ui.com/docs/flip
   */
  const flip = core.flip;

  /**
   * Provides data that allows you to change the size of the floating element —
   * for instance, prevent it from overflowing the clipping boundary or match the
   * width of the reference element.
   * @see https://floating-ui.com/docs/size
   */
  const size = core.size;

  /**
   * Provides data to hide the floating element in applicable situations, such as
   * when it is not in the same clipping context as the reference element.
   * @see https://floating-ui.com/docs/hide
   */
  const hide = core.hide;

  /**
   * Provides data to position an inner element of the floating element so that it
   * appears centered to the reference element.
   * @see https://floating-ui.com/docs/arrow
   */
  const arrow = core.arrow;

  /**
   * Provides improved positioning for inline reference elements that can span
   * over multiple lines, such as hyperlinks or range selections.
   * @see https://floating-ui.com/docs/inline
   */
  const inline = core.inline;

  /**
   * Built-in `limiter` that will stop `shift()` at a certain point.
   */
  const limitShift = core.limitShift;

  /**
   * Computes the `x` and `y` coordinates that will place the floating element
   * next to a given reference element.
   */
  const computePosition = (reference, floating, options) => {
    // This caches the expensive `getClippingElementAncestors` function so that
    // multiple lifecycle resets re-use the same result. It only lives for a
    // single call. If other functions become expensive, we can add them as well.
    const cache = new Map();
    const mergedOptions = {
      platform,
      ...options
    };
    const platformWithCache = {
      ...mergedOptions.platform,
      _c: cache
    };
    return core.computePosition(reference, floating, {
      ...mergedOptions,
      platform: platformWithCache
    });
  };

  exports.arrow = arrow;
  exports.autoPlacement = autoPlacement;
  exports.autoUpdate = autoUpdate;
  exports.computePosition = computePosition;
  exports.detectOverflow = detectOverflow;
  exports.flip = flip;
  exports.getOverflowAncestors = getOverflowAncestors;
  exports.hide = hide;
  exports.inline = inline;
  exports.limitShift = limitShift;
  exports.offset = offset;
  exports.platform = platform;
  exports.shift = shift;
  exports.size = size;

  // Set here as well, so the component scripts find it on pages with an AMD
  // loader.
  window.FloatingUIDOM = exports;

}));

// components/popover/popover.js
(function () {
  // Constants from Base UI's popover, shadcn's reference implementation.

  // The popover's element is the positioner (shadcn's isolate z-50 wrapper,
  // no slot) around the [data-slot=popover-content] popup.
  const POPUP = '[data-slot="popover-content"]';
  // Base UI's PopoverTrigger identifier, shared with DialogTrigger; the
  // data-templ-controls target tells the two apart.
  const CLICK_TRIGGER = "[data-base-ui-click-trigger][data-templ-controls]";

  function isPositioner(el) {
    // The popup is the positioner's slotted child, next to the focus guards.
    return !!el?.querySelector?.(":scope > " + POPUP);
  }

  function allContents() {
    return [...document.querySelectorAll(POPUP)].map((p) => p.parentElement).filter(isPositioner);
  }

  // The id is the popup's, like Base UI's, which data-templ-controls on
  // the triggers names.
  function idOf(content) {
    return popupFor(content)?.id || "";
  }

  function triggersFor(content) {
    return [...document.querySelectorAll('[data-templ-controls="' + idOf(content) + '"]')];
  }

  function triggerFor(content) {
    return triggersFor(content)[0] || null;
  }

  // Base UI keeps the active trigger by the id of the element that opened
  // the popup, a trigger compares it with its own id (useBaseUiId). An
  // element that renders the trigger with an id of its own never matches:
  // that trigger renders no open state, no aria-controls and no focus
  // guards.
  // An open without a trigger (the open prop, window.templ.popover.open)
  // makes the registered trigger the active one, whatever its id.
  function isOpenedByTrigger(trigger, content) {
    return trigger.id === idOf(content) + "-trigger" || content._templProgrammaticOpen === true;
  }

  // The positioner from its popup's id, the popup or the positioner.
  function resolve(target) {
    const el = typeof target === "string" ? document.getElementById(target) : target;
    if (!el) return null;
    if (isPositioner(el)) return el;
    return el.matches?.(POPUP) && isPositioner(el.parentElement) ? el.parentElement : null;
  }

  function contentFor(trigger) {
    return resolve(trigger.getAttribute("data-templ-controls"));
  }

  // The popover trigger an event target sits in, if any.
  function triggerOf(target) {
    const trigger = target.closest && target.closest(CLICK_TRIGGER);
    return trigger && contentFor(trigger) ? trigger : null;
  }

  // The popover positioner an element sits in, if any.
  function positionerOf(target) {
    const popup = target.closest && target.closest(POPUP);
    return popup && isPositioner(popup.parentElement) ? popup.parentElement : null;
  }

  function popupFor(content) {
    return content.querySelector(":scope > " + POPUP);
  }

  // The popup renders the transition status, its positioner the open state.
  function partsOf(content) {
    return { positioner: content, parts: [popupFor(content)] };
  }

  // The positioner's parent is the portal node, which moves to <body>
  // (shadcn portals it the same way).
  function portalNodeOf(content) {
    return content.parentElement;
  }

  // PopoverPortal mounts with the popup.
  function portal(content) {
    const node = portalNodeOf(content);
    window.templ.portal.render(node);
    node.hidden = false;
    wireAria(content);
  }

  // Base UI links Title/Description to the popup via aria-labelledby and
  // aria-describedby with generated ids.
  function wireAria(content) {
    const popup = popupFor(content);
    if (!popup) return;
    const title = popup.querySelector("[data-slot=popover-title]");
    if (title) {
      if (!title.id) title.id = idOf(content) + "-title";
      popup.setAttribute("aria-labelledby", title.id);
    }
    const description = popup.querySelector("[data-slot=popover-description]");
    if (description) {
      if (!description.id) description.id = idOf(content) + "-description";
      popup.setAttribute("aria-describedby", description.id);
    }
  }

  // PopoverPositioner: useAnchorPositioning with the popup collision
  // avoidance, while the popup is mounted.
  function startAutoPositioning(content) {
    stopAutoPositioning(content);
    const trigger = triggerFor(content);
    if (!trigger) return Promise.resolve();
    const positioning = window.templ.anchorPositioning.useAnchorPositioning({
      anchor: trigger,
      positioner: content,
      parts: [content, popupFor(content)],
      side: content.getAttribute("data-templ-side") || "bottom",
      align: content.getAttribute("data-templ-align") || "center",
      sideOffset: parseFloat(content.getAttribute("data-templ-side-offset")) || 0,
      alignOffset: parseFloat(content.getAttribute("data-templ-align-offset")) || 0,
    });
    content._templPositionCleanup = positioning.cleanup;
    return positioning.positioned;
  }

  function stopAutoPositioning(content) {
    if (!content._templPositionCleanup) return;
    content._templPositionCleanup();
    content._templPositionCleanup = null;
  }

  function isOpen(content) {
    return content.hasAttribute("data-open");
  }

  function requestOpenChange(content, nextOpen, details) {
    if (!content || isOpen(content) === nextOpen) return false;
    const accepted = content.dispatchEvent(
      new CustomEvent("popover-open-change", {
        bubbles: true,
        cancelable: true,
        detail: { open: nextOpen },
      }),
    );
    if (!accepted || content.hasAttribute("data-templ-open")) return false;
    if (nextOpen) open(content);
    else close(content, details);
    return true;
  }

  // PopoverPopup's FloatingFocusManager, non modal like shadcn's popover,
  // with PopoverTrigger's focus guards around the trigger while mounted.
  function startFocusManager(content) {
    if (content._templFocus) {
      content._templFocus.open();
      return;
    }
    const trigger = triggerFor(content);
    const popup = popupFor(content);
    const onOpenChange = (open, reason, event) => requestOpenChange(content, open, { reason, event });
    content._templTriggerGuards = trigger && isOpenedByTrigger(trigger, content) ? window.templ.triggerFocusGuards.attach(trigger, {
      positioner: content,
      beforeContentFocusGuard: () => content._templFocus?.beforeGuard,
      onClose: (event) => onOpenChange(false, "focus-out", event),
    }) : null;
    content._templFocus = window.templ.focusManager.useFloatingFocusManager({
      floating: content,
      reference: trigger,
      triggers: triggersFor(content),
      modal: false,
      openInteractionType: content._templOpenMethod ?? null,
      // Opened by touch the popup takes focus, so the virtual keyboard stays
      // closed (createDefaultInitialFocus).
      initialFocus: (interactionType) => (interactionType === "touch" ? popup : true),
      restoreFocus: "popup",
      previousFocusableElement: trigger,
      nextFocusableElement: content._templTriggerGuards?.focusTarget,
      onOpenChange,
    });
  }

  function stopFocusManager(content) {
    content._templFocus?.unmount();
    content._templFocus = null;
    content._templTriggerGuards?.remove();
    content._templTriggerGuards = null;
  }

  function open(target) {
    const content = resolve(target);
    if (!content || isOpen(content)) return;
    allContents().forEach((c) => {
      if (c !== content) close(c);
    });
    portal(content);
    content.hidden = false;
    // PopoverTrigger renders aria-controls while the popup is open
    // (triggerPopupId).
    triggersFor(content).forEach((trigger) => isOpenedByTrigger(trigger, content) && trigger.setAttribute("aria-controls", idOf(content)));
    // useDismiss runs while open. Base UI's non modal popover dismisses a
    // mouse press on the click, a touch on the press.
    content._templDismiss = window.templ.dismiss.useDismiss({
      floating: content,
      reference: triggersFor(content),
      outsidePressEvent: { mouse: "intentional", touch: "sloppy" },
      onOpenChange: (open, reason, event) => requestOpenChange(content, open, { reason, event }),
    });
    startFocusManager(content);

    // Positioned first, then the enter animation plays in place.
    const finish = () => {
      const popup = popupFor(content);
      if (content.hidden) return;
      window.templ.transition.open(partsOf(content));
      const trigger = triggerFor(content);
      if (trigger && isOpenedByTrigger(trigger, content)) {
        trigger.setAttribute("aria-expanded", "true");
        trigger.setAttribute("data-popup-open", "");
        // pressableTriggerOpenStateMapping: pressed only when a press opened it.
        if (!content._templProgrammaticOpen) trigger.setAttribute("data-pressed", "");
      }
    };
    startAutoPositioning(content).then(finish, finish);
  }

  // details { reason, event } of the close, for the focus manager.
  function close(target, details) {
    const content = resolve(target);
    if (!content || content.hidden) return;
    content._templProgrammaticOpen = false;
    content._templDismiss?.();
    content._templDismiss = null;
    content._templFocus?.close(details);
    // Positioned until it unmounts, like Base UI. Unmounting the focus
    // manager returns focus.
    triggersFor(content).forEach((trigger) => trigger.removeAttribute("aria-controls"));
    window.templ.transition.close(partsOf(content), popupFor(content), () => {
      stopAutoPositioning(content);
      stopFocusManager(content);
      content.hidden = true;
      portalNodeOf(content).hidden = true;
    });
    const trigger = triggerFor(content);
    if (trigger) {
      trigger.setAttribute("aria-expanded", "false");
      trigger.removeAttribute("data-popup-open");
      trigger.removeAttribute("data-pressed");
    }
  }

  function closeAll() {
    allContents().forEach((content) => close(content));
  }

  function closeNearest(element) {
    if (!element) return;
    const trigger = triggerOf(element);
    const inner = element.querySelector && element.querySelector(POPUP);
    const content =
      positionerOf(element) ||
      (trigger && contentFor(trigger)) ||
      (inner && isPositioner(inner.parentElement) ? inner.parentElement : null);
    if (content) requestOpenChange(content, false);
  }

  // interactionType is how the trigger opened it (useOpenInteractionType),
  // null for a programmatic open.
  function toggle(target, interactionType = null) {
    const content = resolve(target);
    if (!content) return;
    content._templOpenMethod = interactionType;
    requestOpenChange(content, !isOpen(content));
  }

  // Pointer interactions toggle and dismiss on PRESS, exactly like Base UI.
  // Click is never used for open/close, so the stray click the browser fires
  // on body when the popup ends up under the released pointer is harmless.
  // PopoverTrigger's useClick with its default click event, on every trigger
  // of the popover.
  function listenForClick(content) {
    const cleanups = triggersFor(content).map((trigger) =>
      window.templ.click.useClick(trigger, {
        isOpen: () => isOpen(content),
        onOpenChange(nextOpen, event, pointerType) {
          if (trigger.disabled) return;
          content._templOpenMethod = pointerType || "keyboard";
          requestOpenChange(content, nextOpen);
        },
      }),
    );
    return () => cleanups.forEach((cleanup) => cleanup());
  }

  // Content stays in its hidden portal node until it opens. It unmounts with
  // its portal owner: a portaled one is removed from <body> then.
  window.templ.lifecycle.register(POPUP, {
    init(popup) {
      const content = popup.parentElement;
      const trigger = isPositioner(content) && triggerFor(content);
      if (!trigger) return;
      content._templClickCleanup = listenForClick(content);
      // Server-side open state (Base UI open or defaultOpen).
      if (content.getAttribute("data-templ-open") === "true" || content.hasAttribute("data-templ-default-open")) {
        open(content);
      }
    },
    destroy(popup) {
      const content = popup.parentElement;
      if (!isPositioner(content)) return;
      content._templClickCleanup?.();
      content._templDismiss?.();
      stopAutoPositioning(content);
      stopFocusManager(content);
      window.templ.portal.remove(portalNodeOf(content));
    },
  });

  window.templ = window.templ || {};
  window.templ.popover = {
    open(target) {
      const content = resolve(target);
      if (content && !isOpen(content)) content._templProgrammaticOpen = true;
      open(target);
    },
    close,
    closeAll,
    closeNearest,
    toggle,
    isOpen: (c) => {
      c = resolve(c);
      return !!c && isOpen(c);
    },
  };
})();

// components/radiogroup/radiogroup.js
(function () {
  "use strict";

  // Vanilla port of Base UI's radio group: the item behavior comes from
  // radio/root/RadioRoot.tsx, the group behavior from
  // radio-group/RadioGroup.tsx, the arrow keys and the roving tab stop from
  // the composite block. Clicks and Space forward to the visually hidden
  // native radio beside the item; arrow keys move the focus and select the
  // focused item (RadioGroup marks arrow navigation as touched, the focused
  // radio then clicks its hidden input).

  const GROUP = '[data-slot="radio-group"]';
  const ITEM = '[data-slot="radio-group-item"]';
  // Base UI renders the hidden input right beside the item, without markers.
  const INPUT = ITEM + ' + input[type="radio"]';

  function inputOf(item) {
    const next = item.nextElementSibling;
    return next && next.matches(INPUT) ? next : null;
  }

  function itemOf(input) {
    return input.matches && input.matches(INPUT) ? input.previousElementSibling : null;
  }

  function itemsOf(group) {
    return Array.from(group.querySelectorAll(ITEM));
  }

  function isDisabled(item, input) {
    return (input && input.disabled) || item.getAttribute("aria-disabled") === "true";
  }

  function isReadOnly(item) {
    return item.getAttribute("aria-readonly") === "true";
  }

  function groupOf(input) {
    return input.closest(GROUP);
  }

  function requestValueChange(input) {
    const group = groupOf(input);
    // The browser checks a radio before click listeners run, so the state
    // before this click lives on the item (RadioRoot reads its own checked).
    const item = itemOf(input);
    if (!group || (item && item.getAttribute("aria-checked") === "true")) return true;
    const change = new CustomEvent("radio-group-value-change", {
      bubbles: true,
      cancelable: true,
      detail: { value: input.value },
    });
    const accepted = group.dispatchEvent(change);
    // Controlled: the Base UI value prop on the group, the owner commits.
    return accepted && !group.hasAttribute("data-templ-value");
  }

  // Port of utils/dispatchClickWithModifiers.ts: the constructed click keeps
  // the source event's modifier state and still runs native activation
  // behavior (selecting the radio).
  function forwardClick(target, sourceEvent) {
    target.dispatchEvent(
      new PointerEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        detail: 0,
        shiftKey: sourceEvent.shiftKey,
        ctrlKey: sourceEvent.ctrlKey,
        altKey: sourceEvent.altKey,
        metaKey: sourceEvent.metaKey,
      }),
    );
  }

  function syncItem(item, input) {
    const checked = !!input && input.checked;
    item.setAttribute("aria-checked", String(checked));
    item.toggleAttribute("data-checked", checked);
    item.toggleAttribute("data-composite-item-active", checked);
    item.toggleAttribute("data-unchecked", !checked);
    const indicator = item.querySelector('[data-slot="radio-group-indicator"]');
    if (indicator) {
      // Base UI unmounts the indicator while unchecked; we toggle [hidden].
      indicator.hidden = !checked;
      indicator.toggleAttribute("data-checked", checked);
      indicator.toggleAttribute("data-unchecked", !checked);
    }
    return checked;
  }

  function syncGroup(group) {
    itemsOf(group).forEach((item) => syncItem(item, inputOf(item)));
  }

  // RadioGroup's CompositeRoot: both orientations, loop, no Home and End,
  // Shift is the only modifier that does not cancel the navigation. Its
  // default tab stop is the checked radio, else the first enabled one.
  function initGroup(group) {
    syncGroup(group);
    group._templComposite = window.templ.composite.useCompositeRoot(group, {
      items: () => itemsOf(group),
      rtl: () => window.templ.direction.useDirection(group) === "rtl",
      modifierKeys: ["Shift"],
    });
    // RadioGroup's onKeyDownCapture: an arrow key marks the group touched,
    // so the radio it focuses selects itself.
    group._templKeyDownCapture = (e) => {
      if (e.key.startsWith("Arrow")) group._templTouched = true;
    };
    group.addEventListener("keydown", group._templKeyDownCapture, true);
  }

  function destroyGroup(group) {
    group._templComposite?.cleanup();
    group._templComposite = null;
    group.removeEventListener("keydown", group._templKeyDownCapture, true);
  }

  function syncByInput(input) {
    // RadioGroup holds one value: checking a radio unchecks the others of
    // the group (they share no name unless the group has one, so the browser
    // does not), and the whole group resyncs.
    const group = groupOf(input);
    if (group) {
      if (input.checked) {
        itemsOf(group).forEach((item) => {
          const other = inputOf(item);
          if (other && other !== input) other.checked = false;
        });
      }
      syncGroup(group);
    } else {
      const item = itemOf(input);
      if (item) syncItem(item, input);
    }
  }

  // RadioRoot onClick: cancel the click's default (a wrapping label would
  // otherwise forward it to the input a second time) and select through the
  // hidden input so the native change event fires.
  document.addEventListener("click", (e) => {
    const item = e.target.closest && e.target.closest(ITEM);
    if (!item || e.defaultPrevented) return;
    const input = inputOf(item);
    if (!input) return;
    if (isDisabled(item, input)) {
      // useButton prevents clicks on disabled non-native buttons.
      e.preventDefault();
      return;
    }
    if (isReadOnly(item)) return;
    e.preventDefault();
    forwardClick(input, e);
  });

  document.addEventListener("change", (e) => {
    if (itemOf(e.target)) syncByInput(e.target);
  });

  document.addEventListener("keydown", (e) => {
    const item = e.target;
    if (!item.matches || !item.matches(ITEM)) return;
    const input = inputOf(item);
    if (isDisabled(item, input)) return;
    if (e.key === "Enter") {
      // RadioRoot onKeyDown: a radio only activates with Space.
      e.preventDefault();
      return;
    }
    if (e.key === " ") {
      // useButton: composite items activate Space on keydown.
      e.preventDefault();
      if (input && !isReadOnly(item)) forwardClick(input, e);
      return;
    }
  });

  // RadioRoot's onFocus: after an arrow key the focused radio selects itself.
  document.addEventListener("focusin", (e) => {
    const item = e.target;
    if (!item.matches || !item.matches(ITEM) || e.defaultPrevented) return;
    const group = item.closest(GROUP);
    if (!group?._templTouched) return;
    const input = inputOf(item);
    if (isDisabled(item, input) || isReadOnly(item)) return;
    group._templTouched = false;
    if (input) input.click();
  });

  // Focus on the hidden input (label clicks, programmatic focus) belongs on
  // the item root (RadioRoot's input onFocus).
  document.addEventListener("focusin", (e) => {
    const item = itemOf(e.target);
    if (item) item.focus();
  });

  let labelId = 0;

  function setupItem(item) {
    const input = inputOf(item);
    if (!input) return;
    // The clicks dispatched on the hidden input are an implementation detail
    // and must not reach ancestors, which already receive the original click
    // (RadioRoot's input onClick).
    input.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!requestValueChange(input)) e.preventDefault();
    });
    // useAriaLabelledBy fallback: the span control is labelled by the native
    // label associated with the hidden input.
    if (!item.hasAttribute("aria-labelledby") && !item.hasAttribute("aria-label")) {
      const label =
        input.parentElement && input.parentElement.tagName === "LABEL"
          ? input.parentElement
          : input.labels && input.labels[0];
      if (label) {
        if (!label.id) {
          labelId += 1;
          label.id = (input.id || "templ-radio-" + labelId) + "-label";
        }
        item.setAttribute("aria-labelledby", label.id);
      }
    }
  }

  window.templ.lifecycle.register(ITEM, { init: setupItem });
  window.templ.lifecycle.register(GROUP, { init: initGroup, destroy: destroyGroup });
})();

// components/select/select.js
(function () {
  // Constants from Base UI's select, shadcn's reference implementation.
  const SIDE_OFFSET = 4;
  const COLLISION_PADDING = 5;
  const MARGIN = 10; // aligned mode: minimum distance to the viewport edges
  const MIN_HEIGHT = 100; // less room than this -> fall back to popper
  const TRIGGER_COLLISION = 20; // trigger this close to an edge -> popper
  const TOL = 1; // scroll edge tolerance
  const ARROW_TICK_MS = 40; // hovering a scroll arrow scrolls one item per tick
  const SELECTED_DELAY = 400; // mouseup selection stays disabled this long after open

  // The select's element is the positioner (no slot upstream) around the
  // [data-slot=select-content] popup.
  const POPUP = '[data-slot="select-content"]';
  const TRIGGER = '[data-slot="select-trigger"]';
  const ITEM = '[data-slot="select-item"]';
  const ARROWS = '[data-slot="select-scroll-up-button"], [data-slot="select-scroll-down-button"]';

  function isPositioner(el) {
    // The popup is the positioner's slotted child, next to the focus guards.
    return !!el?.querySelector?.(":scope > " + POPUP);
  }

  function allContents() {
    return [...document.querySelectorAll(POPUP)].map((p) => p.parentElement).filter(isPositioner);
  }

  function positionerOf(target) {
    const popup = target && target.closest && target.closest(POPUP);
    return popup && isPositioner(popup.parentElement) ? popup.parentElement : null;
  }

  // The id is the popup's, like Base UI's list, which data-templ-controls on
  // the trigger names.
  function triggerFor(content) {
    return document.querySelector(TRIGGER + '[data-templ-controls="' + popupFor(content).id + '"]');
  }

  function contentFor(trigger) {
    const el = document.getElementById(trigger.getAttribute("data-templ-controls"));
    return el?.matches(POPUP) ? el.parentElement : null;
  }

  // SelectRoot renders its hidden input after its children, so after the
  // trigger among its siblings.
  const INPUT = 'input[aria-hidden="true"][tabindex="-1"]';

  function inputFor(trigger) {
    let el = trigger.nextElementSibling;
    while (el && !el.matches(INPUT)) el = el.nextElementSibling;
    return el;
  }

  function triggerOfInput(input) {
    let el = input.previousElementSibling;
    while (el && !el.matches(TRIGGER)) el = el.previousElementSibling;
    return el;
  }

  // SelectIcon renders the open state too.
  function iconFor(trigger) {
    return trigger.querySelector(':scope > svg[aria-hidden="true"]');
  }

  // SelectItemIndicator, mounted while its item is selected.
  function indicatorOf(item) {
    return item.querySelector(':scope > span[aria-hidden="true"]');
  }

  function setSelected(item, selected) {
    item.toggleAttribute("data-selected", selected);
    item.setAttribute("aria-selected", selected ? "true" : "false");
    const indicator = indicatorOf(item);
    if (indicator) indicator.hidden = !selected;
  }

  // Base UI's Select.Group names its label (Select.GroupLabel has an id).
  function wireGroups(content) {
    let n = 0;
    content.querySelectorAll('[data-slot="select-group"]').forEach((group) => {
      const label = group.querySelector(':scope > [data-slot="select-label"]');
      if (!label) return;
      if (!label.id) label.id = popupFor(content).id + "-label-" + ++n;
      group.setAttribute("aria-labelledby", label.id);
    });
  }

  // Base UI's Select.ItemText has no slot; it is the item's first child.
  function itemTextOf(item) {
    return item.firstElementChild || item;
  }

  function itemTextOrNull(item) {
    return item ? itemTextOf(item) : null;
  }

  function labelOf(item) {
    return item.getAttribute("data-templ-label") || itemTextOf(item).textContent.trim();
  }

  function valueSpanFor(trigger) {
    return trigger.querySelector('[data-slot="select-value"]');
  }

  // SelectValue: the items label of the value, else the raw value, else
  // (no value) the placeholder. The labels come with the value's template.
  function renderValue(span, value) {
    const items = span.querySelector(":scope > template[data-templ-items]");
    const entry = items && [...items.content.children].find((e) => e.getAttribute("data-templ-value") === value);
    [...span.childNodes].forEach((node) => node !== items && node.remove());
    let nodes;
    if (entry) nodes = [...entry.cloneNode(true).childNodes];
    else if (value !== "") nodes = [document.createTextNode(value)];
    else nodes = [document.createTextNode(span.getAttribute("data-templ-placeholder") || "")];
    span.prepend(...nodes);
  }

  function popupFor(content) {
    return content.querySelector(":scope > " + POPUP);
  }

  // SelectList has no slot; it is the popup's listbox between the scroll
  // arrows.
  function viewportFor(content) {
    return popupFor(content).querySelector(':scope > [role="listbox"]');
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function maxScrollTop(el) {
    return Math.max(0, el.scrollHeight - el.clientHeight);
  }

  function isAlignMode(content) {
    return content.getAttribute("data-templ-align-item-with-trigger") !== "false";
  }

  // The popup renders the transition status, its positioner the open state.
  function partsOf(content) {
    return { positioner: content, parts: [popupFor(content)] };
  }

  function isOpen(content) {
    return !!content && content.hasAttribute("data-open");
  }



  // The positioner's parent is the portal node, which moves to <body>
  // (shadcn portals it the same way).
  function portalNodeOf(content) {
    return content.parentElement;
  }

  // SelectPortal mounts on the first open and stays: Base UI keeps the
  // select's positioner mounted (hidden) once it opened.
  function portal(content) {
    const node = portalNodeOf(content);
    window.templ.portal.render(node);
    node.hidden = false;
  }

  // SelectPopup's FloatingFocusManager: non modal, focus returns to the
  // trigger on unmount.
  function startFocusManager(content, trigger) {
    if (content._templFocus) {
      content._templFocus.open();
      return;
    }
    content._templFocus = window.templ.focusManager.useFloatingFocusManager({
      floating: content,
      reference: trigger,
      modal: false,
      openInteractionType: content._templOpenMethod === "programmatic" ? null : content._templOpenMethod,
      restoreFocus: true,
      onOpenChange: (open) => requestOpenChange(content, open),
    });
  }

  function stopFocusManager(content) {
    content._templFocus?.unmount();
    content._templFocus = null;
  }

  // ----- list navigation and typeahead ---------------------------------------

  function itemsIn(content) {
    return [...content.querySelectorAll(ITEM)];
  }

  function selectedIndexOf(content) {
    const index = itemsIn(content).findIndex((item) => item.hasAttribute("data-selected"));
    return index === -1 ? null : index;
  }

  // The item's highlight, with SelectItem's roving tabindex.
  function highlight(content, index) {
    content._templActiveIndex = index;
    itemsIn(content).forEach((item, i) => {
      item.toggleAttribute("data-highlighted", i === index);
      item.tabIndex = i === index ? 0 : -1;
    });
  }

  // SelectRoot's useListNavigation and useTypeahead. Disabled items are
  // highlighted (an empty disabledIndices), typeahead skips them, and typing
  // on the closed trigger selects the match.
  function startListNavigation(content, trigger) {
    const popup = popupFor(content);
    const items = () => itemsIn(content);
    const activeIndex = () => content._templActiveIndex ?? null;
    const selectedIndex = () => selectedIndexOf(content);
    const enabled = () => !trigger.disabled && trigger.getAttribute("aria-readonly") !== "true";
    content._templNav = window.templ.listNavigation.useListNavigation({
      floating: popup,
      reference: trigger,
      items,
      activeIndex,
      selectedIndex,
      disabledIndices: [],
      isOpen: () => isOpen(content),
      onNavigate(index) {
        // Retain the highlight while transitioning out.
        if (index === null && !isOpen(content)) return;
        highlight(content, index);
      },
      onOpenChange(open) {
        if (enabled()) requestOpenChange(content, open, "keyboard");
      },
    });
    content._templTypeahead = window.templ.typeahead.useTypeahead({
      elements: [trigger, popup],
      labels: () => items().map(labelOf),
      activeIndex,
      selectedIndex,
      isOpen: () => isOpen(content),
      disabledIndices: (index) => {
        const item = items()[index];
        return !item || item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true";
      },
      onMatch(index) {
        if (!enabled()) return;
        if (isOpen(content)) {
          highlight(content, index);
          content._templNav.sync();
        } else {
          selectItem(content, items()[index]);
        }
      },
    });
  }

  function stopListNavigation(content) {
    content._templNav?.cleanup();
    content._templTypeahead?.cleanup();
    content._templNav = null;
    content._templTypeahead = null;
  }

  // Clears everything a previous open left behind on the positioner, popup
  // and list.
  function resetInlineStyles(content) {
    ["position", "left", "right", "top", "bottom", "height", "maxHeight", "marginTop", "marginBottom"].forEach(
      (prop) => (content.style[prop] = ""),
    );
    const popup = popupFor(content);
    if (popup) popup.style.height = "";
    setListFunctionalStyles(content, false);
  }

  // LIST_FUNCTIONAL_STYLES: while the popup is aligned with the trigger the
  // list is the scroller, otherwise the popup scrolls.
  function setListFunctionalStyles(content, on) {
    const list = viewportFor(content);
    if (!list) return;
    list.style.position = on ? "relative" : "";
    list.style.maxHeight = on ? "100%" : "";
    list.style.overflowX = on ? "hidden" : "";
    list.style.overflowY = on ? "auto" : "";
  }


  // Overlays the menu so the selected item sits on the trigger with its text
  // aligned to the trigger text. Port of Base UI's SelectPopup align logic.
  // Runs after the first positioning pass, which sets the CSS variables;
  // returns false when Base UI falls back to popper positioning.
  function positionAligned(content, trigger) {
    const popup = popupFor(content);
    const viewport = viewportFor(content);
    const valueEl = valueSpanFor(trigger);
    const textEl =
      itemTextOrNull(content.querySelector(ITEM + "[data-selected]")) ||
      itemTextOrNull(content.querySelector(ITEM));

    const docEl = document.documentElement;
    const triggerRect = trigger.getBoundingClientRect();
    const positionerRect = content.getBoundingClientRect(); // natural size from the popper pass
    // The list's natural height, measured before the aligned styles stretch
    // the popup (scrollHeight can never report less than the client height).
    const naturalScrollHeight = viewport.scrollHeight;
    const popupStyles = window.getComputedStyle(popup);
    const borderBottom = parseFloat(popupStyles.borderBottomWidth) || 0;
    const maxPopupHeight = parseFloat(popupStyles.maxHeight) || Infinity;
    const viewportHeight = docEl.clientHeight - MARGIN * 2;
    const viewportWidth = docEl.clientWidth;
    const availableSpaceBeneathTrigger = viewportHeight - triggerRect.bottom + triggerRect.height;

    let alignedLeft = triggerRect.left;
    let offsetY = 0;
    let textRect = null;
    if (textEl && valueEl) {
      const valueRect = valueEl.getBoundingClientRect();
      textRect = textEl.getBoundingClientRect();
      alignedLeft = positionerRect.left + (valueRect.left - textRect.left);
      offsetY =
        textRect.top - positionerRect.top + textRect.height / 2 -
        (valueRect.top - triggerRect.top + valueRect.height / 2);
    }

    const idealHeight = availableSpaceBeneathTrigger + offsetY + MARGIN + borderBottom;
    let height = Math.min(viewportHeight, idealHeight);
    const maxHeight = viewportHeight - MARGIN * 2;
    const scrollTop = idealHeight - height;

    content.style.left =
      clamp(
        alignedLeft,
        COLLISION_PADDING,
        Math.max(COLLISION_PADDING, viewportWidth - COLLISION_PADDING - positionerRect.width),
      ) + "px";
    content.style.height = height + "px";
    content.style.maxHeight = "none";
    content.style.marginTop = MARGIN + "px";
    content.style.marginBottom = MARGIN + "px";
    popup.style.height = "100%";
    setListFunctionalStyles(content, true);

    const max = maxScrollTop(viewport);
    const isTopPositioned = scrollTop >= max - TOL;

    if (isTopPositioned) {
      height = Math.min(viewportHeight, positionerRect.height) - (scrollTop - max);
    }

    if (
      triggerRect.top < TRIGGER_COLLISION ||
      triggerRect.bottom > viewportHeight - TRIGGER_COLLISION ||
      Math.ceil(height) + TOL < Math.min(naturalScrollHeight, MIN_HEIGHT)
    ) {
      return false;
    }

    content._templReachedMax = false;

    if (isTopPositioned) {
      const topOffset = Math.max(0, viewportHeight - idealHeight);
      content.style.top = (positionerRect.height >= maxHeight ? 0 : topOffset) + "px";
      content.style.height = height + "px";
      viewport.scrollTop = maxScrollTop(viewport);
    } else {
      content.style.top = "auto";
      content.style.bottom = "0px";
      viewport.scrollTop = scrollTop;
    }

    if (textRect) {
      const clampedY = clamp(
        positionerRect.height > 0
          ? ((textRect.top + textRect.height / 2 - positionerRect.top) / positionerRect.height) * 100
          : 50,
        0,
        100,
      );
      popup.style.setProperty("--transform-origin", "50% " + clampedY + "%");
    }

    if (height >= viewportHeight || height >= maxPopupHeight) {
      content._templReachedMax = true;
    }
    return true;
  }

  // SelectPositioner: useAnchorPositioning with the dropdown collision
  // avoidance for the popper mode. While the popup is aligned with the trigger
  // (alignItemWithTrigger, not for touch opens) the positioner is fixed, its
  // side is "none", anchor tracking is off and positionAligned places it,
  // once per open. When that does not fit, the select falls back to the
  // popper mode until it unmounts.
  function startAutoPositioning(content, trigger) {
    stopAutoPositioning(content);
    const popup = popupFor(content);
    if (!popup || !viewportFor(content)) return Promise.resolve();
    const alignActive = isAlignMode(content) && content._templOpenMethod !== "touch" && !content._templAlignFallback;
    content._templAligned = false;
    resetInlineStyles(content);
    // The aligned positioner is fixed to the viewport, like SelectPositioner's,
    // also while its natural size is measured.
    if (alignActive) content.style.position = "fixed";
    let placed = false;
    const positioning = window.templ.anchorPositioning.useAnchorPositioning({
      anchor: trigger,
      positioner: content,
      parts: [content, popup],
      side: content.getAttribute("data-templ-side") || "bottom",
      align: content.getAttribute("data-templ-align") || "center",
      sideOffset: parseFloat(content.getAttribute("data-templ-side-offset")) || SIDE_OFFSET,
      alignOffset: parseFloat(content.getAttribute("data-templ-align-offset")) || 0,
      collisionAvoidance: { fallbackAxisSide: "none" },
      disableAnchorTracking: alignActive,
      applyPosition: () => !alignActive,
      onPosition(result, side) {
        trigger.setAttribute("data-popup-side", side);
        if (!alignActive) {
          updateScrollArrows(content);
          return;
        }
        if (placed) return;
        placed = true;
        [content, popup].forEach((part) => part.setAttribute("data-side", "none"));
        if (positionAligned(content, trigger)) {
          content._templAligned = true;
          updateScrollArrows(content);
          return;
        }
        content._templAlignFallback = true;
        startAutoPositioning(content, trigger);
      },
    });
    content._templPositionCleanup = positioning.cleanup;
    return positioning.positioned;
  }

  function stopAutoPositioning(content) {
    if (!content._templPositionCleanup) return;
    content._templPositionCleanup();
    content._templPositionCleanup = null;
  }

  // ----- scroll arrows + capped grow-on-scroll (Base UI behavior) -----------

  // SelectRoot's handleScrollArrowVisibility with the arrows'
  // SelectScrollArrow: an arrow mounts while the list can scroll its way
  // (never for a touch open), with the positioner's side, and the list hides
  // its scrollbar while one is mounted (hasScrollArrows).
  function updateScrollArrows(content) {
    const list = viewportFor(content);
    const up = content.querySelector('[data-slot="select-scroll-up-button"]');
    const down = content.querySelector('[data-slot="select-scroll-down-button"]');
    if (!list || !up || !down) return;
    const max = maxScrollTop(list);
    const scrollTop = clamp(list.scrollTop, 0, max);
    const touch = content._templOpenMethod === "touch";
    const side = content.getAttribute("data-side") || "bottom";
    [[up, scrollTop > 0], [down, scrollTop < max]].forEach(([arrow, visible]) => {
      visible = visible && !touch;
      arrow.hidden = !visible;
      arrow.toggleAttribute("data-visible", visible);
      arrow.setAttribute("data-side", side);
    });
    list.style.scrollbarWidth = !up.hidden || !down.hidden ? "none" : "";
  }

  // In aligned mode scrolling first consumes the remaining space toward the
  // viewport edge (capped by the popup's max-height), then scrolls the list.
  function handleAlignedScroll(content) {
    const viewport = viewportFor(content);
    const popup = popupFor(content);
    if (!viewport || !popup) return;

    const isTopPositioned = content.style.top === "0px";
    const isBottomPositioned = content.style.bottom === "0px";

    if (content._templReachedMax || !content._templAligned || (!isTopPositioned && !isBottomPositioned)) {
      updateScrollArrows(content);
      return;
    }

    const currentHeight = content.getBoundingClientRect().height;
    const maxPopupHeight = parseFloat(window.getComputedStyle(popup).maxHeight) || Infinity;
    const maxAvailableHeight = Math.min(
      document.documentElement.clientHeight - MARGIN * 2,
      maxPopupHeight,
    );

    const scrollTop = viewport.scrollTop;
    const max = maxScrollTop(viewport);

    let nextScrollTop = null;
    const diff = isTopPositioned ? max - scrollTop : scrollTop;
    const nextHeight = Math.min(currentHeight + diff, maxAvailableHeight);

    if (diff <= TOL) {
      const heightDelta = clamp(diff, 0, maxAvailableHeight - currentHeight);
      if (heightDelta > 0) {
        content.style.height = currentHeight + heightDelta + "px";
      }
      viewport.scrollTop = isTopPositioned ? maxScrollTop(viewport) : 0;
      if (maxAvailableHeight - (currentHeight + heightDelta) <= TOL) {
        content._templReachedMax = true;
      }
      updateScrollArrows(content);
      return;
    }

    if (maxAvailableHeight - nextHeight > TOL) {
      nextScrollTop = isTopPositioned ? Infinity : 0;
    } else if (isBottomPositioned && scrollTop < max) {
      const overshoot = currentHeight + diff - maxAvailableHeight;
      nextScrollTop = scrollTop - (diff - overshoot);
    }

    const nextPositionerHeight = Math.ceil(nextHeight);
    if (nextPositionerHeight !== 0) {
      content.style.height = nextPositionerHeight + "px";
    }

    if (nextScrollTop != null) {
      const target = clamp(nextScrollTop, 0, maxScrollTop(viewport));
      if (Math.abs(viewport.scrollTop - target) > TOL) {
        viewport.scrollTop = target;
      }
    }

    if (nextPositionerHeight >= maxAvailableHeight - TOL) {
      content._templReachedMax = true;
    }
    updateScrollArrows(content);
  }

  // Hovering a scroll arrow scrolls one item per tick, keeping the next item
  // clear of the arrow overlay (Base UI's getTargetScrollTop).
  function targetScrollTop(items, isUp, scrollTop, clientHeight, arrowHeight, max) {
    if (isUp) {
      let firstVisibleIndex = 0;
      const visibleTop = scrollTop + arrowHeight - TOL;
      for (let i = 0; i < items.length; i += 1) {
        if (items[i].offsetTop >= visibleTop) {
          firstVisibleIndex = i;
          break;
        }
      }
      const targetIndex = Math.max(0, firstVisibleIndex - 1);
      const target = items[targetIndex];
      return targetIndex < firstVisibleIndex && target
        ? clamp(target.offsetTop - arrowHeight, 0, max)
        : 0;
    }

    let lastVisibleIndex = items.length - 1;
    const visibleBottom = scrollTop + clientHeight - arrowHeight + TOL;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].offsetTop + items[i].offsetHeight > visibleBottom) {
        lastVisibleIndex = Math.max(0, i - 1);
        break;
      }
    }
    const targetIndex = Math.min(items.length - 1, lastVisibleIndex + 1);
    const target = items[targetIndex];
    return targetIndex > lastVisibleIndex && target
      ? clamp(target.offsetTop + target.offsetHeight - clientHeight + arrowHeight, 0, max)
      : max;
  }

  let arrowTimer = null;

  function stopArrowScroll() {
    clearTimeout(arrowTimer);
    arrowTimer = null;
  }

  function arrowScrollStep(content, isUp, arrow) {
    const viewport = viewportFor(content);
    if (!viewport) return;
    updateScrollArrows(content);
    const max = maxScrollTop(viewport);
    const scrollTop = clamp(viewport.scrollTop, 0, max);
    if (scrollTop === (isUp ? 0 : max)) {
      stopArrowScroll();
      return;
    }
    const items = [...content.querySelectorAll(ITEM)];
    viewport.scrollTop = targetScrollTop(
      items,
      isUp,
      scrollTop,
      viewport.clientHeight,
      arrow.offsetHeight || 0,
      max,
    );
    arrowTimer = setTimeout(() => arrowScrollStep(content, isUp, arrow), ARROW_TICK_MS);
  }

  document.addEventListener("mouseover", (e) => {
    if (!(e.target instanceof Element)) return;
    const arrow = e.target.closest(ARROWS);
    if (!arrow || arrowTimer) return;
    const content = positionerOf(arrow);
    if (content) arrowScrollStep(content, arrow.matches('[data-slot="select-scroll-up-button"]'), arrow);
  });

  document.addEventListener("mouseout", (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest(ARROWS)) {
      stopArrowScroll();
    }
  });

  // ----- open / close -------------------------------------------------------

  function open(content, trigger, openMethod) {
    allContents().forEach((c) => {
      if (c !== content) close(c);
    });
    content._templOpenMethod = openMethod || "programmatic";
    // A press on the trigger can open the popup under the pointer (aligned
    // mode). Mouseup selection stays disabled briefly so releasing over the
    // selected item or a neighboring item doesn't commit an accidental
    // selection (Base UI's selectionRef + SELECTED_DELAY). Dragging can
    // re-arm unselected mouseup sooner, see the pointermove handler.
    content._templSelection = {
      allowSelectedMouseUp: false,
      allowUnselectedMouseUp: false,
      dragY: 0,
    };
    clearTimeout(content._templSelectedDelay);
    content._templSelectedDelay = setTimeout(() => {
      content._templSelection.allowSelectedMouseUp = true;
      content._templSelection.allowUnselectedMouseUp = true;
    }, SELECTED_DELAY);
    portal(content);
    // SelectPositioner's InternalBackdrop: the select is modal, the trigger
    // stays pressable through the hole.
    window.templ.internalBackdrop.mount(content, trigger);
    content._templDismiss ??= window.templ.dismiss.useDismiss({
      floating: content,
      reference: trigger,
      onOpenChange: (open) => requestOpenChange(content, open),
    });
    startFocusManager(content, trigger);
    content.hidden = false;

    // Positioned first, then the enter animation plays in place.
    const finish = () => {
      const popup = popupFor(content);
      if (content.hidden || !content.isConnected) return;
      // useAnchoredPopupScrollLock measures the positioned popup for touch opens.
      content._templReleaseScroll?.();
      content._templReleaseScroll = window.templ.scrollLock.anchoredPopup(
        true, content._templOpenMethod === "touch", content, trigger,
      );
      window.templ.transition.open(partsOf(content));
      // SelectTrigger renders aria-controls while open.
      trigger.setAttribute("aria-controls", popupFor(content).id);
      trigger.setAttribute("aria-expanded", "true");
      trigger.setAttribute("data-popup-open", "");
      trigger.setAttribute("data-pressed", "");
      iconFor(trigger)?.setAttribute("data-popup-open", "");
      content._templNav?.open();
      content._templTypeahead?.reset();
    };
    startAutoPositioning(content, trigger).then(finish, finish);
  }

  function close(content) {
    if (content.hidden) return;
    content._templDismiss?.();
    content._templDismiss = null;
    stopArrowScroll();
    clearTimeout(content._templSelectedDelay);
    content._templSelection = {
      allowSelectedMouseUp: false,
      allowUnselectedMouseUp: false,
      dragY: 0,
    };
    content._templFocus?.close();
    content._templNav?.close();
    content._templTypeahead?.reset();
    window.templ.internalBackdrop.inert(content);
    // Aligned mode has no exit animation (animate-none, like shadcn), so
    // the close completes on the next frame. Positioned until it unmounts,
    // and the alignment fallback holds until then too. Unmounting the focus
    // manager returns focus.
    window.templ.transition.close(partsOf(content), popupFor(content), () => {
      stopAutoPositioning(content);
      stopFocusManager(content);
      highlight(content, null);
      content._templAlignFallback = false;
      content.hidden = true;
      window.templ.internalBackdrop.remove(content);
      // data-popup-side follows the mounted popup.
      triggerFor(content)?.removeAttribute("data-popup-side");
    });
    content._templReleaseScroll?.();
    content._templReleaseScroll = null;
    const trigger = triggerFor(content);
    if (trigger) {
      trigger.removeAttribute("aria-controls");
      trigger.setAttribute("aria-expanded", "false");
      trigger.removeAttribute("data-popup-open");
      trigger.removeAttribute("data-pressed");
      iconFor(trigger)?.removeAttribute("data-popup-open");
    }
  }

  function closeAll() {
    allContents().forEach(close);
  }

  function requestOpenChange(content, nextOpen, openMethod) {
    if (!content || isOpen(content) === nextOpen) return false;
    const accepted = content.dispatchEvent(
      new CustomEvent("select-open-change", {
        bubbles: true,
        cancelable: true,
        detail: {
          open: nextOpen,
          openMethod: nextOpen ? openMethod || "programmatic" : null,
        },
      }),
    );
    if (!accepted || content.hasAttribute("data-templ-open")) return false;
    const trigger = triggerFor(content);
    if (nextOpen && trigger) open(content, trigger, openMethod);
    else if (!nextOpen) close(content);
    return true;
  }

  function selectItem(content, item) {
    const trigger = triggerFor(content);
    if (!trigger) return;
  if (trigger.getAttribute("aria-readonly") === "true") return;
    const value = item.getAttribute("data-templ-value") || "";
    const label = labelOf(item);

    const accepted = trigger.dispatchEvent(
      new CustomEvent("select-change", {
        bubbles: true,
        cancelable: true,
        detail: { value: value, label: label },
      }),
    );
    if (!accepted) return;

    // Controlled: the Base UI value prop, the owner commits.
    if (!trigger.hasAttribute("data-templ-value")) commitValue(trigger, content, value);
    requestOpenChange(content, false);
  }

  // Renders a value: the selected item, the value's label and the hidden
  // input.
  function commitValue(trigger, content, value) {
    content.querySelectorAll(ITEM).forEach((i) => setSelected(i, (i.getAttribute("data-templ-value") || "") === value));

    // The null item ("") selects no value: the value shows its label and
    // stays a placeholder.
    const span = valueSpanFor(trigger);
    if (span) {
      renderValue(span, value);
      span.toggleAttribute("data-placeholder", value === "");
    }
    trigger.toggleAttribute("data-placeholder", value === "");

    const input = inputFor(trigger);
    if (input && input.value !== value) {
      input.value = value;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  // A content mounts with its popup and unmounts with its portal owner: a
  // portaled one is removed from <body> then.
  window.templ.lifecycle.register(POPUP, {
    init(popup) {
      const content = popup.parentElement;
      const trigger = isPositioner(content) && triggerFor(content);
      if (!trigger) return;
      startListNavigation(content, trigger);
      // SelectPopup leaves aria-orientation out once it has a list.
      popup.removeAttribute("aria-orientation");
      wireGroups(content);
      // Server-side open state (Base UI open or defaultOpen). A server open
      // has no pointer, so it is programmatic.
      if (content.getAttribute("data-templ-open") === "true" || content.hasAttribute("data-templ-default-open")) {
        open(content, trigger, "programmatic");
      }
    },
    destroy(popup) {
      const content = popup.parentElement;
      if (!isPositioner(content)) return;
      stopListNavigation(content);
      stopAutoPositioning(content);
      content._templReleaseScroll?.();
      content._templReleaseScroll = null;
      content._templDismiss?.();
      stopFocusManager(content);
      window.templ.portal.remove(portalNodeOf(content));
    },
  });

  // ----- events -------------------------------------------------------------

  // Pointer interactions toggle and dismiss on PRESS, exactly like Base UI.
  // Click is never used for open/close, so the stray click the browser fires
  // on <body> after the menu opened over the trigger is naturally harmless.
  function toggle(trigger, openMethod) {
    const content = contentFor(trigger);
    if (!content) return;
    requestOpenChange(content, !isOpen(content), openMethod);
  }

  // Pendant of floating-ui useClick's pointerTypeRef: pointerdown marks the
  // trigger, the click that follows the same press is skipped. A click
  // without the mark (a <label for> forward, keyboard activation, or a
  // programmatic .click()) toggles instead.
  const pressedTriggers = new WeakSet();

  function isMouseWithinBounds(e, el) {
    const rect = el.getBoundingClientRect();
    return (
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom
    );
  }

  // Pendant of SelectTrigger's mousedown handler: the press that opened the
  // popup cancels the open again when released outside the trigger and the
  // popup positioner.
  function armCancelOpen(trigger, content) {
    // Firefox can fire the mouseup upon mousedown, hence the deferred attach.
    setTimeout(() => {
      document.addEventListener(
        "mouseup",
        (e) => {
          const target = e.target instanceof Element ? e.target : null;
          // Don't treat the release as an outside press when it lands on the
          // trigger or inside the popup (or their children).
          if (target && (trigger.contains(target) || content.contains(target))) return;
          if (isMouseWithinBounds(e, trigger)) return;
          close(content);
        },
        { once: true },
      );
    }, 0);
  }

  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    const trigger = e.target.closest(TRIGGER);
    if (trigger) {
      // Touch opens on the click that fires at release (Base UI opens on
      // the compat mousedown, which for touch also fires post-touchend).
      // Opening at press would put the aligned popup under the still-down
      // finger, and the tap's click, hit-tested at the release point,
      // would land on the item above the trigger and instantly commit it.
      trigger._templOpenMethod = e.pointerType;
      if (e.pointerType === "touch") return;
      pressedTriggers.add(trigger);
      if (!trigger.disabled) {
        const content = contentFor(trigger);
        if (content) {
          if (isOpen(content)) {
            requestOpenChange(content, false);
          } else {
            requestOpenChange(content, true, e.pointerType);
            armCancelOpen(trigger, content);
          }
        }
      }
      return;
    }
    // Pendant of SelectItem's allowMouseSelectionRef: a real pointer click
    // only commits when its press started on the item. The stray click the
    // browser hit-tests onto the popup that just opened over the trigger
    // (touch fires its compatibility click at the tap position) never did.
    const item = e.target.closest(ITEM);
    if (item) {
      item._templPointerType = e.pointerType;
      item._templAllowMouseSelection = true;
      const content = positionerOf(item);
      if (content && content._templSelection) content._templSelection.dragY = 0;
    }
  });

  document.addEventListener("pointerover", (e) => {
    if (!(e.target instanceof Element)) return;
    const item = e.target.closest(ITEM);
    if (item) item._templPointerType = e.pointerType;
  });

  document.addEventListener("pointercancel", (e) => {
    if (!(e.target instanceof Element)) return;
    const trigger = e.target.closest(TRIGGER);
    if (!trigger) return;
    trigger._templOpenMethod = null;
    pressedTriggers.delete(trigger);
  });

  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const trigger = e.target.closest(TRIGGER);
    if (trigger) {
      if (pressedTriggers.has(trigger)) {
        pressedTriggers.delete(trigger);
        return;
      }
      const openMethod = trigger._templOpenMethod || (e.detail === 0 ? "keyboard" : "mouse");
      trigger._templOpenMethod = null;
      if (!trigger.disabled) {
        toggle(trigger, openMethod);
      }
      return;
    }

    const item = e.target.closest(ITEM);
    if (item) {
      const content = positionerOf(item);
      if (!content) return;
      // Virtual clicks (detail 0: keyboard, assistive technology, .click())
      // represent explicit activation and always commit; so do touch clicks,
      // whose press necessarily started on the item.
      const isMouseClick = (item._templPointerType || "mouse") !== "touch";
      const isVirtualClick = e.detail === 0;
      const isInvalidMouseClick =
        isMouseClick && !isVirtualClick && !item._templAllowMouseSelection;
      item._templAllowMouseSelection = false;
      if (item.hasAttribute("data-disabled") || isInvalidMouseClick) return;
      selectItem(content, item);
    }
  });

  // Pendant of SelectItem's mouseup: releasing a press that started on the
  // trigger commits the item under the pointer (press trigger, drag, release
  // to select), once the SELECTED_DELAY / drag guards allow it. Touch never
  // selects on mouseup, only on click.
  document.addEventListener("mouseup", (e) => {
    if (!(e.target instanceof Element)) return;
    const item = e.target.closest(ITEM);
    if (!item) return;
    const content = positionerOf(item);
    const selection = content && content._templSelection;
    if (!selection) return;
    selection.dragY = 0;
    if (item.hasAttribute("data-disabled") || item._templPointerType === "touch") return;
    // Regular clicks are committed by the click event.
    if (item._templAllowMouseSelection) return;
    const selected = item.hasAttribute("data-selected");
    if (
      (!selection.allowSelectedMouseUp && selected) ||
      (!selection.allowUnselectedMouseUp && !selected)
    ) {
      return;
    }
    item._templAllowMouseSelection = true;
    item.click();
    item._templAllowMouseSelection = false;
  });

  document.addEventListener("keydown", (e) => {
    if (!(e.target instanceof Element)) return;
    const trigger = e.target.closest(TRIGGER);
    if (trigger) {
      pressedTriggers.delete(trigger); // like useClick's onKeyDown reset
      trigger._templOpenMethod = null;
      return;
    }
    // SelectItem is a button: Enter and Space commit the item. A Space that
    // continues a typeahead never gets here, useTypeahead stops it.
    const item = e.target.closest(ITEM);
    if (!item || (e.key !== "Enter" && e.key !== " ")) return;
    const content = positionerOf(item);
    if (!content) return;
    e.preventDefault();
    if (!item.hasAttribute("data-disabled")) selectItem(content, item);
  });

  // SelectItem's onPointerMove, the highlight itself follows the pointer
  // through the list navigation.
  document.addEventListener("pointermove", (e) => {
    if (!(e.target instanceof Element)) return;
    const item = e.target.closest(ITEM);
    if (!item) return;
    // Dragging with the button held re-arms unselected mouseup selection
    // before SELECTED_DELAY has elapsed, once the drag covers >= 8px.
    if (e.pointerType === "mouse" && e.buttons === 1) {
      const content = positionerOf(item);
      if (content && content._templSelection) {
        content._templSelection.dragY += e.movementY;
        if (content._templSelection.dragY ** 2 >= 64) {
          content._templSelection.allowUnselectedMouseUp = true;
        }
      }
    }
  });

  // SelectTrigger's onFocus: an open aligned popup closes, it would cover the
  // trigger, and the portal mounts a tick later (forceMount) to have the
  // items ready before the first open.
  document.addEventListener("focusin", (e) => {
    const trigger = e.target instanceof Element && e.target.closest(TRIGGER);
    const content = trigger && contentFor(trigger);
    if (!content) return;
    // A press on the trigger opens before the focus it causes, which Base
    // UI's handler sees with the state from before the press.
    if (isOpen(content) && content._templAligned && !pressedTriggers.has(trigger)) requestOpenChange(content, false);
    setTimeout(() => {
      if (content.isConnected && portalNodeOf(content).hidden) portal(content);
    }, 0);
  });

  // The hidden input's onFocus moves focus to the trigger, its onChange
  // takes a browser autofill: the item whose value or label matches.
  document.addEventListener("focusin", (e) => {
    if (!(e.target instanceof Element) || !e.target.matches(INPUT)) return;
    triggerOfInput(e.target)?.focus({ focusVisible: true });
  });

  document.addEventListener("change", (e) => {
    const input = e.target;
    if (!(input instanceof Element) || !input.matches(INPUT) || !e.isTrusted) return;
    const trigger = triggerOfInput(input);
    const content = trigger && contentFor(trigger);
    if (!content || trigger.disabled || trigger.getAttribute("aria-readonly") === "true") return;
    const next = input.value.toLowerCase();
    const match = itemsIn(content).find((item) =>
      (item.getAttribute("data-templ-value") || "").toLowerCase() === next || labelOf(item).toLowerCase() === next);
    if (match) selectItem(content, match);
  });

  window.addEventListener(
    "scroll",
    (e) => {
      const inMenu = e.target instanceof Element && positionerOf(e.target);
      if (inMenu) {
        if (inMenu._templAligned) {
          handleAlignedScroll(inMenu);
        } else {
          updateScrollArrows(inMenu);
        }
        return;
      }
    },
    true,
  );

  // The owner's API: setValue is the pendant of the value prop a page
  // renders a controlled select with.
  window.templ = window.templ || {};
  window.templ.select = {
    setValue(trigger, value) {
      const content = contentFor(trigger);
      if (!content) return;
      if (trigger.hasAttribute("data-templ-value")) trigger.setAttribute("data-templ-value", value);
      commitValue(trigger, content, value);
    },
  };
})();

// components/sidebar/sidebar.js
(function () {
  "use strict";

  const SIDEBAR_COOKIE_NAME = "sidebar_state";
  const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
  const SIDEBAR_KEYBOARD_SHORTCUT = "b";
  const MOBILE_QUERY = "(max-width: 767px)";

  // shadcn has one SidebarProvider context; the port marker names each
  // sidebar so several can live on a page.
  const WRAPPER = "[data-templ-sidebar-id]";

  function wrapperFor(sidebarId) {
    return document.querySelector('[data-templ-sidebar-id="' + sidebarId + '"]');
  }

  // SidebarProvider.openMobile survives the Sheet's viewport-driven unmount.
  function openMobileOf(sidebarId) {
    return !!anyWrapper(sidebarId)?._templOpenMobile;
  }

  // SidebarProvider.setOpenMobile: state is independent of the mounted Sheet.
  function setOpenMobile(open, sidebarId) {
    const wrapper = anyWrapper(sidebarId);
    if (!wrapper) return;
    wrapper._templOpenMobile = !!open;
    if (!window.matchMedia(MOBILE_QUERY).matches) return;
    const popup = document.getElementById(wrapper.getAttribute("data-templ-sidebar-id") + "-mobile");
    const dialog = window.templ?.dialog;
    if (!popup || !dialog) return;
    if (open && !dialog.isOpen(popup)) dialog.open(popup);
    else if (!open && dialog.isOpen(popup)) dialog.close(popup);
  }

  // shadcn's Sidebar renders its children in the mobile sheet below md and
  // in sidebar-inner otherwise: they render once and move between the two.
  function place(sidebar) {
    const sidebarId = sidebar.getAttribute("data-templ-sidebar-id");
    const inner = sidebar.querySelector('[data-slot="sidebar-inner"]');
    const portal = document.querySelector('[data-templ-sidebar-mobile-portal="' + sidebarId + '"]');
    if (!inner || !portal) return;

    const isMobile = window.matchMedia(MOBILE_QUERY).matches;
    const from = isMobile ? inner : portal;
    const to = isMobile ? portal : inner;
    if (from.firstChild) to.append(...from.childNodes);
    syncTooltips(sidebarId);

    // Mount/unmount the Sheet with open={openMobile}, as in shadcn's Sidebar.
    const popup = document.getElementById(sidebarId + "-mobile");
    const dialog = window.templ?.dialog;
    if (!popup || !dialog) return;
    if (isMobile && openMobileOf(sidebarId) && !dialog.isOpen(popup)) {
      dialog.open(popup);
    } else if (!isMobile && dialog.isOpen(popup)) {
      dialog.close(popup);
    }
  }

  window.templ.lifecycle.register(WRAPPER, { init: place });
  window.addEventListener("resize", () => document.querySelectorAll(WRAPPER).forEach(place));

  // SidebarMenuButton's TooltipContent: hidden={state !== "collapsed" ||
  // isMobile}, unless the tooltip prop sets hidden itself.
  function syncTooltips(sidebarId) {
    const wrapper = wrapperFor(sidebarId);
    const portal = document.querySelector('[data-templ-sidebar-mobile-portal="' + sidebarId + '"]');
    const hidden = wrapper?.getAttribute("data-state") !== "collapsed" || window.matchMedia(MOBILE_QUERY).matches;
    [wrapper, portal].forEach((root) => {
      root?.querySelectorAll("[data-templ-tooltip-trigger]").forEach((trigger) => {
        const popup = document.getElementById(trigger.getAttribute("data-templ-tooltip-trigger"));
        if (!popup || popup.hasAttribute("data-templ-tooltip-hidden")) return;
        popup.hidden = hidden;
      });
    });
  }

  function toggleSidebar(sidebarId) {
    // shadcn's toggleSidebar: setOpenMobile((open) => !open) below md.
    if (window.matchMedia(MOBILE_QUERY).matches) {
      setOpenMobile(!openMobileOf(sidebarId), sidebarId);
      return;
    }

    const wrapper = wrapperFor(sidebarId);
    if (!wrapper) return;
    const mode = wrapper.getAttribute("data-templ-collapsible");
    if (mode === "none") return;

    const collapsed = wrapper.getAttribute("data-state") !== "collapsed";
    wrapper.setAttribute("data-state", collapsed ? "collapsed" : "expanded");
    // Like shadcn, data-collapsible carries the mode only while collapsed,
    // so icon/offcanvas selectors need no extra state check.
    wrapper.setAttribute("data-collapsible", collapsed ? mode : "");

    syncTooltips(sidebarId);

    document.cookie =
      SIDEBAR_COOKIE_NAME +
      "=" +
      (collapsed ? "false" : "true") +
      "; path=/; max-age=" +
      SIDEBAR_COOKIE_MAX_AGE;
  }

  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    // SidebarTrigger and SidebarRail; the port marker names their sidebar.
    const trigger = e.target.closest("[data-templ-sidebar-trigger]");
    if (!trigger) return;
    const targetId = trigger.getAttribute("data-templ-sidebar-trigger");
    if (targetId) toggleSidebar(targetId);
  });

  // Sheet onOpenChange={setOpenMobile}; unmount closes do not change state.
  document.addEventListener("dialog-open-change", (event) => {
    if (!(event.target instanceof Element)) return;
    const id = event.target.id;
    if (!id.endsWith("-mobile")) return;
    const sidebarId = id.slice(0, -"-mobile".length);
    if (wrapperFor(sidebarId)) setOpenMobile(event.detail.open, sidebarId);
  });

  // The useSidebar pendant: the same seven members as the React hook,
  // addressing the first sidebar unless a sidebarId is given.
  function anyWrapper(sidebarId) {
    return sidebarId
      ? wrapperFor(sidebarId)
      : document.querySelector(WRAPPER);
  }

  window.templ = window.templ || {};
  window.templ.sidebar = {
    state(sidebarId) {
      return anyWrapper(sidebarId)?.getAttribute("data-state") || null;
    },
    open(sidebarId) {
      return this.state(sidebarId) === "expanded";
    },
    setOpen(open, sidebarId) {
      const wrapper = anyWrapper(sidebarId);
      if (!wrapper) return;
      if (this.open(sidebarId) !== open) {
        toggleSidebar(wrapper.getAttribute("data-templ-sidebar-id"));
      }
    },
    openMobile(sidebarId) {
      return openMobileOf(sidebarId);
    },
    setOpenMobile(open, sidebarId) {
      setOpenMobile(open, sidebarId);
    },
    isMobile() {
      return window.matchMedia(MOBILE_QUERY).matches;
    },
    // The subscription half of useSidebar().isMobile: calls fn with the
    // current value now and again whenever it changes, like a re-render.
    // fn returns false when its elements are gone (the unmount pendant),
    // which unsubscribes it.
    onMobileChange(fn) {
      const query = window.matchMedia(MOBILE_QUERY);
      const listener = () => {
        if (fn(query.matches) === false) query.removeEventListener("change", listener);
      };
      query.addEventListener("change", listener);
      listener();
    },
    toggleSidebar(sidebarId) {
      const wrapper = anyWrapper(sidebarId);
      if (wrapper) toggleSidebar(wrapper.getAttribute("data-templ-sidebar-id"));
    },
  };

  // Cmd/Ctrl + shortcut key toggles the sidebar.
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.length !== 1) return;
    const wrapper = document.querySelector(WRAPPER);
    if (!wrapper || e.key.toLowerCase() !== SIDEBAR_KEYBOARD_SHORTCUT) return;
    e.preventDefault();
    toggleSidebar(wrapper.getAttribute("data-templ-sidebar-id"));
  });
})();

// components/toast/toast.js
// Port of @base-ui/react toast 1.6.0 (createToastManager, store, Provider,
// Viewport, Root, Content, Title, Description, Action, Close) with shadcn's
// Toaster and ToastList: the Toaster's templates render each toast.
(function () {
  "use strict";

  const VIEWPORT = '[data-slot="toast-viewport"]';

  const SWIPE_THRESHOLD = 40;
  const REVERSE_CANCEL_THRESHOLD = 10;
  const OPPOSITE_DIRECTION_DAMPING_FACTOR = 0.5;
  const MIN_DRAG_THRESHOLD = 1;
  const TOAST_SWIPE_IGNORE_SELECTOR = "[data-base-ui-swipe-ignore],[data-swipe-ignore]";
  // ToastRoot's default swipeDirection.
  const swipeDirections = ["down", "right"];

  let counter = 0;
  function generateId(prefix) {
    counter += 1;
    return `${prefix}-${Math.random().toString(36).slice(2, 6)}-${counter}`;
  }

  const isFocusVisible = (element) => {
    if (!element) return false;
    try {
      return element.matches(":focus-visible");
    } catch {
      return true;
    }
  };
  const contains = (parent, child) => !!parent && !!child && parent.contains(child);

  function createTimeout() {
    let id = 0;
    return {
      start(delay, fn) {
        clearTimeout(id);
        id = setTimeout(fn, delay);
      },
      clear() {
        clearTimeout(id);
      },
    };
  }

  // ----- createToastManager -------------------------------------------------

  function createToastManager() {
    const listeners = new Set();
    function emit(data) {
      listeners.forEach((listener) => listener(data));
    }
    return {
      " subscribe"(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      add(options) {
        const id = options.id || generateId("toast");
        emit({ action: "add", options: { ...options, id, transitionStatus: "starting" } });
        return id;
      },
      close(id) {
        emit({ action: "close", options: { id } });
      },
      update(id, updates) {
        emit({ action: "update", options: { ...updates, id } });
      },
      promise(promiseValue, options) {
        let handledPromise = promiseValue;
        emit({
          action: "promise",
          options: {
            ...options,
            promise: promiseValue,
            setPromise(promise) {
              handledPromise = promise;
            },
          },
        });
        return handledPromise;
      },
    };
  }

  function resolvePromiseOptions(options, result) {
    if (typeof options === "string") return { description: options };
    if (typeof options === "function") {
      const resolvedOptions = options(result);
      return typeof resolvedOptions === "string" ? { description: resolvedOptions } : resolvedOptions;
    }
    return options;
  }

  // ----- store --------------------------------------------------------------

  function createToastMetadata(toasts) {
    const metadata = new Map();
    let visibleIndex = 0;
    let offsetY = 0;
    toasts.forEach((toast, toastIndex) => {
      const isEnding = toast.transitionStatus === "ending";
      metadata.set(toast.id, { value: toast, domIndex: toastIndex, visibleIndex: isEnding ? -1 : visibleIndex, offsetY });
      offsetY += toast.height || 0;
      if (!isEnding) visibleIndex += 1;
    });
    return metadata;
  }

  // Marks the active (non-ending) toasts beyond limit as limited, newest
  // first.
  function applyLimited(toasts, limit) {
    let activeIndex = 0;
    return toasts.map((toast) => {
      if (toast.transitionStatus === "ending") return toast;
      const limited = activeIndex >= limit;
      activeIndex += 1;
      return toast.limited === limited ? toast : { ...toast, limited };
    });
  }

  const selectors = {
    toast: (state, id) => state.toastMetadata.get(id)?.value,
    toastIndex: (state, id) => state.toastMetadata.get(id)?.domIndex ?? -1,
    toastOffsetY: (state, id) => state.toastMetadata.get(id)?.offsetY ?? 0,
    toastVisibleIndex: (state, id) => state.toastMetadata.get(id)?.visibleIndex ?? -1,
    isEmpty: (state) => state.toasts.length === 0,
    expanded: (state) => state.hovering || state.focused,
    expandedOrOutOfFocus: (state) => state.hovering || state.focused || !state.isWindowFocused,
  };

  class ToastStore {
    timers = new Map();
    areTimersPaused = false;

    constructor(initialState, onChange) {
      this.state = { ...initialState, toastMetadata: createToastMetadata(initialState.toasts) };
      this.onChange = onChange;
    }

    set(key, value) {
      this.update({ [key]: value });
    }

    update(updates) {
      this.state = { ...this.state, ...updates };
      this.onChange();
    }

    setFocused(focused) {
      this.set("focused", focused);
    }

    setHovering(hovering) {
      this.set("hovering", hovering);
    }

    setIsWindowFocused(isWindowFocused) {
      this.set("isWindowFocused", isWindowFocused);
    }

    setPrevFocusElement(prevFocusElement) {
      this.set("prevFocusElement", prevFocusElement);
    }

    removeToast(toastId, behavior = {}) {
      const index = selectors.toastIndex(this.state, toastId);
      if (index === -1) return;
      const toast = this.state.toasts[index];
      if (!behavior.skipOnRemove) toast?.onRemove?.();
      const newToasts = [...this.state.toasts];
      newToasts.splice(index, 1);
      this.setToasts(newToasts);
    }

    addToast = (toast) => {
      const { timeout, limit } = this.state;
      const id = toast.id || generateId("toast");
      if (toast.id) {
        const existingToast = selectors.toast(this.state, toast.id);
        if (existingToast) {
          if (existingToast.transitionStatus === "ending") {
            this.removeToast(toast.id, { skipOnRemove: true });
          } else {
            const { id: ignoredId, transitionStatus: ignoredTransitionStatus, ...updates } = toast;
            this.updateToastInternal(toast.id, updates, { resetTimer: true, markUpdated: true });
            return toast.id;
          }
        }
      }
      const toastToAdd = { ...toast, id, updateKey: 0, transitionStatus: "starting" };
      const updatedToasts = [toastToAdd, ...this.state.toasts];
      this.setToasts(applyLimited(updatedToasts, limit));
      const duration = toastToAdd.timeout ?? timeout;
      if (toastToAdd.type !== "loading" && duration > 0) {
        this.scheduleTimer(id, duration, () => this.closeToast(id));
      }
      if (selectors.expandedOrOutOfFocus(this.state)) this.pauseTimers();
      return id;
    };

    updateToast = (id, updates) => {
      this.updateToastInternal(id, updates, { markUpdated: true });
    };

    updateToastInternal = (id, updates, behavior = {}) => {
      const { timeout, toasts } = this.state;
      const prevToast = selectors.toast(this.state, id) ?? null;
      if (!prevToast) return;
      // Ignore updates for toasts that are already closing.
      if (prevToast.transitionStatus === "ending") return;
      const nextToast = {
        ...prevToast,
        ...updates,
        ...(behavior.markUpdated && { updateKey: (prevToast.updateKey ?? 0) + 1 }),
      };
      this.setToasts(toasts.map((toast) => (toast.id === id ? nextToast : toast)));
      const nextTimeout = nextToast.timeout ?? timeout;
      const prevTimeout = prevToast?.timeout ?? timeout;
      const timeoutUpdated = Object.hasOwn(updates, "timeout");
      const shouldHaveTimer = nextToast.transitionStatus !== "ending" && nextToast.type !== "loading" && nextTimeout > 0;
      const hasTimer = this.timers.has(id);
      const timeoutChanged = prevTimeout !== nextTimeout;
      const wasLoading = prevToast?.type === "loading";
      if (!shouldHaveTimer && hasTimer) {
        this.clearTimer(id);
        return;
      }
      if (shouldHaveTimer && (!hasTimer || timeoutChanged || timeoutUpdated || wasLoading || behavior.resetTimer)) {
        this.clearTimer(id);
        this.scheduleTimer(id, nextTimeout, () => this.closeToast(id));
        if (selectors.expandedOrOutOfFocus(this.state)) this.pauseTimers();
      }
    };

    closeToast = (toastId) => {
      const closeAll = toastId === undefined;
      const { limit, toasts } = this.state;
      let toastsToClose;
      if (closeAll) {
        toastsToClose = toasts;
        this.clearTimers();
      } else {
        const toast = selectors.toast(this.state, toastId);
        if (!toast) return;
        toastsToClose = [toast];
        this.clearTimer(toastId);
      }
      const endingToasts = toasts.map((item) =>
        closeAll || item.id === toastId ? { ...item, transitionStatus: "ending", height: 0 } : item,
      );
      const newToasts = applyLimited(endingToasts, limit);
      const updates = { toasts: newToasts, toastMetadata: createToastMetadata(newToasts) };
      const hasActiveToasts = newToasts.some((toast) => toast.transitionStatus !== "ending");
      if (!hasActiveToasts) {
        updates.hovering = false;
        updates.focused = false;
      }
      this.update(updates);
      toastsToClose.forEach((toast) => {
        if (toast.transitionStatus !== "ending") toast.onClose?.();
      });
      this.handleFocusManagement(toastId);
    };

    promiseToast = (promiseValue, options) => {
      // Create a loading toast (which does not auto-dismiss).
      const loadingOptions = resolvePromiseOptions(options.loading);
      const id = this.addToast({ ...loadingOptions, type: "loading" });
      const handledPromise = promiseValue
        .then((result) => {
          const successOptions = resolvePromiseOptions(options.success, result);
          this.updateToast(id, { ...successOptions, type: "success", timeout: successOptions.timeout });
          return result;
        })
        .catch((error) => {
          const errorOptions = resolvePromiseOptions(options.error, error);
          this.updateToast(id, { ...errorOptions, type: "error", timeout: errorOptions.timeout });
          return Promise.reject(error);
        });
      if ({}.hasOwnProperty.call(options, "setPromise")) options.setPromise(handledPromise);
      return handledPromise;
    };

    pauseTimers() {
      if (this.areTimersPaused) return;
      this.areTimersPaused = true;
      this.timers.forEach((timer) => {
        if (timer.timeout) {
          timer.timeout.clear();
          const elapsed = Date.now() - timer.start;
          const remaining = timer.delay - elapsed;
          timer.remaining = remaining > 0 ? remaining : 0;
        }
      });
    }

    resumeTimers() {
      if (!this.areTimersPaused) return;
      this.areTimersPaused = false;
      this.timers.forEach((timer, id) => {
        timer.remaining = timer.remaining > 0 ? timer.remaining : timer.delay;
        timer.timeout ??= createTimeout();
        timer.timeout.start(timer.remaining, () => {
          this.handleTimerFired(id);
          timer.callback();
        });
        timer.start = Date.now();
      });
    }

    restoreFocusToPrevElement() {
      this.state.prevFocusElement?.focus({ preventScroll: true });
    }

    handleDocumentPointerDown = (event) => {
      if (event.pointerType !== "touch") return;
      if (contains(this.state.viewport, event.target)) return;
      // Explicit touch activity outside the viewport ends the paused state.
      this.resumeTimers();
      this.update({ hovering: false, focused: false });
    };

    scheduleTimer(id, delay, callback) {
      const start = Date.now();
      const shouldStartActive = !selectors.expandedOrOutOfFocus(this.state);
      const currentTimeout = shouldStartActive ? createTimeout() : undefined;
      currentTimeout?.start(delay, () => {
        this.handleTimerFired(id);
        callback();
      });
      this.timers.set(id, { timeout: currentTimeout, start: shouldStartActive ? start : 0, delay, remaining: delay, callback });
    }

    clearTimers() {
      this.timers.forEach((timer) => timer.timeout?.clear());
      this.timers.clear();
      this.areTimersPaused = false;
    }

    clearTimer(id) {
      this.timers.get(id)?.timeout?.clear();
      this.timers.delete(id);
      this.resetPausedStateIfNoTimersRemain();
    }

    handleTimerFired(id) {
      this.timers.delete(id);
      this.resetPausedStateIfNoTimersRemain();
    }

    resetPausedStateIfNoTimersRemain() {
      if (this.timers.size === 0) this.areTimersPaused = false;
    }

    setToasts(newToasts) {
      const updates = { toasts: newToasts, toastMetadata: createToastMetadata(newToasts) };
      if (newToasts.length === 0) {
        updates.hovering = false;
        updates.focused = false;
      }
      this.update(updates);
    }

    handleFocusManagement(toastId) {
      const activeEl = document.activeElement;
      if (!this.state.viewport || !contains(this.state.viewport, activeEl) || !isFocusVisible(activeEl)) return;
      if (toastId === undefined) {
        this.restoreFocusToPrevElement();
        return;
      }
      const toasts = this.state.toasts;
      const currentIndex = selectors.toastIndex(this.state, toastId);
      let nextToast = null;
      // Try to find the next toast that isn't animating out
      let index = currentIndex + 1;
      while (index < toasts.length) {
        if (toasts[index].transitionStatus !== "ending") {
          nextToast = toasts[index];
          break;
        }
        index += 1;
      }
      // Go backwards if no next toast is found
      if (!nextToast) {
        index = currentIndex - 1;
        while (index >= 0) {
          if (toasts[index].transitionStatus !== "ending") {
            nextToast = toasts[index];
            break;
          }
          index -= 1;
        }
      }
      if (nextToast) nextToast.ref?.current?.focus();
      else this.restoreFocusToPrevElement();
    }
  }

  // ----- ToastRoot ----------------------------------------------------------

  function applyDirectionalDamping(deltaX, deltaY) {
    const damp = (d) => (d > 0 ? d ** OPPOSITE_DIRECTION_DAMPING_FACTOR : -(Math.abs(d) ** OPPOSITE_DIRECTION_DAMPING_FACTOR));
    let newDeltaX = deltaX;
    let newDeltaY = deltaY;
    if (!swipeDirections.includes("left") && !swipeDirections.includes("right")) {
      newDeltaX = damp(deltaX);
    } else {
      if (!swipeDirections.includes("right") && deltaX > 0) newDeltaX = damp(deltaX);
      if (!swipeDirections.includes("left") && deltaX < 0) newDeltaX = damp(deltaX);
    }
    if (!swipeDirections.includes("up") && !swipeDirections.includes("down")) {
      newDeltaY = damp(deltaY);
    } else {
      if (!swipeDirections.includes("down") && deltaY > 0) newDeltaY = damp(deltaY);
      if (!swipeDirections.includes("up") && deltaY < 0) newDeltaY = damp(deltaY);
    }
    return { x: newDeltaX, y: newDeltaY };
  }

  function getDisplacement(direction, deltaX, deltaY) {
    switch (direction) {
      case "up":
        return -deltaY;
      case "down":
        return deltaY;
      case "left":
        return -deltaX;
      case "right":
        return deltaX;
      default:
        return 0;
    }
  }

  function getElementTransform(element) {
    const transform = getComputedStyle(element).transform;
    let translateX = 0;
    let translateY = 0;
    let scale = 1;
    if (transform && transform !== "none") {
      const matrix = transform.match(/matrix(?:3d)?\(([^)]+)\)/);
      if (matrix) {
        const values = matrix[1].split(", ").map(parseFloat);
        if (values.length === 6) {
          translateX = values[4];
          translateY = values[5];
          scale = Math.sqrt(values[0] * values[0] + values[1] * values[1]);
        } else if (values.length === 16) {
          translateX = values[12];
          translateY = values[13];
          scale = values[0];
        }
      }
    }
    return { x: translateX, y: translateY, scale };
  }

  // Mounts one toast of ToastList from the Toaster's template. The element
  // keeps ToastRoot's React state.
  function mountToast(provider, toast) {
    const { store, portal } = provider;
    const el = portal.querySelector("template[data-templ-toast-list]").content.firstElementChild.cloneNode(true);
    const content = el.querySelector('[data-slot="toast-content"]');
    const title = el.querySelector('[data-slot="toast-title"]');
    const description = el.querySelector('[data-slot="toast-description"]');
    const action = el.querySelector('[data-slot="toast-action"]');
    const close = el.querySelector('[data-slot="toast-close"]');
    const r = {
      id: toast.id,
      el,
      content,
      title,
      description,
      action,
      close,
      titleText: title.parentElement,
      icon: null,
      iconType: undefined,
      titleId: undefined,
      descriptionId: undefined,
      ownTitleId: "base-ui-" + generateId("toast-title"),
      ownDescriptionId: "base-ui-" + generateId("toast-description"),
      closeHasFocus: false,
      isSwiping: false,
      isRealSwipe: false,
      currentSwipeDirection: undefined,
      dragDismissed: false,
      dragOffset: { x: 0, y: 0 },
      initialTransform: { x: 0, y: 0, scale: 1 },
      lockedDirection: null,
      dragStartPos: { x: 0, y: 0 },
      intendedSwipeDirection: undefined,
      maxSwipeDisplacement: 0,
      cancelledSwipe: false,
      swipeCancelBaseline: { x: 0, y: 0 },
      isFirstPointerMove: false,
      activePointerId: null,
      dragAbortController: null,
      ending: false,
    };
    title.remove();
    description.remove();
    action.remove();
    const toastOf = () => selectors.toast(store.state, r.id);

    // recalculateHeight
    r.recalculateHeight = () => {
      const previousHeight = el.style.height;
      el.style.height = "auto";
      const height = el.offsetHeight;
      el.style.height = previousHeight;
      const current = toastOf();
      if (!current) return;
      store.updateToastInternal(r.id, {
        ref: { current: el },
        height,
        ...(current.transitionStatus === "starting" ? { transitionStatus: undefined } : {}),
      });
    };

    const setDragOffset = (next) => {
      r.dragOffset = next;
    };

    const handleSwipeEnd = (event) => {
      if (event.pointerId !== r.activePointerId) return;
      r.activePointerId = null;
      r.dragAbortController?.abort();
      r.dragAbortController = null;
      r.isSwiping = false;
      r.isRealSwipe = false;
      r.lockedDirection = null;
      const resolvedInitialTransform = r.initialTransform;
      if (event.type === "pointercancel" || r.cancelledSwipe) {
        setDragOffset({ x: resolvedInitialTransform.x, y: resolvedInitialTransform.y });
        r.currentSwipeDirection = undefined;
        provider.render();
        return;
      }
      let shouldClose = false;
      const deltaX = r.dragOffset.x - resolvedInitialTransform.x;
      const deltaY = r.dragOffset.y - resolvedInitialTransform.y;
      let dismissDirection;
      for (const direction of swipeDirections) {
        if (direction === "right" && deltaX > SWIPE_THRESHOLD) dismissDirection = "right";
        if (direction === "left" && deltaX < -SWIPE_THRESHOLD) dismissDirection = "left";
        if (direction === "down" && deltaY > SWIPE_THRESHOLD) dismissDirection = "down";
        if (direction === "up" && deltaY < -SWIPE_THRESHOLD) dismissDirection = "up";
        if (dismissDirection) {
          shouldClose = true;
          break;
        }
      }
      if (shouldClose) {
        r.currentSwipeDirection = dismissDirection;
        r.dragDismissed = true;
        store.closeToast(r.id);
      } else {
        setDragOffset({ x: resolvedInitialTransform.x, y: resolvedInitialTransform.y });
        r.currentSwipeDirection = undefined;
        provider.render();
      }
    };
    r.handleSwipeEnd = handleSwipeEnd;

    el.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (event.pointerType === "touch") store.pauseTimers();
      const target = event.target;
      const isInteractiveElement = target
        ? target.closest(`button,a,input,textarea,[role="button"],${TOAST_SWIPE_IGNORE_SELECTOR}`)
        : false;
      if (isInteractiveElement) return;
      r.cancelledSwipe = false;
      r.intendedSwipeDirection = undefined;
      r.maxSwipeDisplacement = 0;
      r.activePointerId = event.pointerId;
      r.dragStartPos = { x: event.clientX, y: event.clientY };
      r.swipeCancelBaseline = r.dragStartPos;
      const transform = getElementTransform(el);
      r.initialTransform = transform;
      setDragOffset({ x: transform.x, y: transform.y });
      r.isSwiping = true;
      r.isRealSwipe = false;
      r.lockedDirection = null;
      r.isFirstPointerMove = true;
      store.setHovering(true);
      r.dragAbortController?.abort();
      const dragAbortController = new AbortController();
      r.dragAbortController = dragAbortController;
      document.addEventListener("pointerup", handleSwipeEnd, { signal: dragAbortController.signal });
      document.addEventListener("pointercancel", handleSwipeEnd, { signal: dragAbortController.signal });
      el.setPointerCapture?.(event.pointerId);
    });

    el.addEventListener("pointermove", (event) => {
      if (event.pointerId !== r.activePointerId) return;
      // Prevent text selection on Safari
      event.preventDefault();
      if (r.isFirstPointerMove) {
        r.dragStartPos = { x: event.clientX, y: event.clientY };
        r.isFirstPointerMove = false;
      }
      const { clientY, clientX, movementX, movementY } = event;
      if ((movementY < 0 && clientY > r.swipeCancelBaseline.y) || (movementY > 0 && clientY < r.swipeCancelBaseline.y)) {
        r.swipeCancelBaseline = { x: r.swipeCancelBaseline.x, y: clientY };
      }
      if ((movementX < 0 && clientX > r.swipeCancelBaseline.x) || (movementX > 0 && clientX < r.swipeCancelBaseline.x)) {
        r.swipeCancelBaseline = { x: clientX, y: r.swipeCancelBaseline.y };
      }
      const deltaX = clientX - r.dragStartPos.x;
      const deltaY = clientY - r.dragStartPos.y;
      const cancelDeltaY = clientY - r.swipeCancelBaseline.y;
      const cancelDeltaX = clientX - r.swipeCancelBaseline.x;
      // React state set in this handler is read on the next event.
      const lockedDirection = r.lockedDirection;
      if (!r.isRealSwipe) {
        const movementDistance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        if (movementDistance >= MIN_DRAG_THRESHOLD) {
          r.isRealSwipe = true;
          if (lockedDirection === null) {
            const hasHorizontal = swipeDirections.includes("left") || swipeDirections.includes("right");
            const hasVertical = swipeDirections.includes("up") || swipeDirections.includes("down");
            if (hasHorizontal && hasVertical) {
              r.lockedDirection = Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical";
            }
          }
        }
      }
      let candidate;
      if (!r.intendedSwipeDirection) {
        if (lockedDirection === "vertical") {
          if (deltaY > 0) candidate = "down";
          else if (deltaY < 0) candidate = "up";
        } else if (lockedDirection === "horizontal") {
          if (deltaX > 0) candidate = "right";
          else if (deltaX < 0) candidate = "left";
        } else if (Math.abs(deltaX) >= Math.abs(deltaY)) {
          candidate = deltaX > 0 ? "right" : "left";
        } else {
          candidate = deltaY > 0 ? "down" : "up";
        }
        if (candidate && swipeDirections.includes(candidate)) {
          r.intendedSwipeDirection = candidate;
          r.maxSwipeDisplacement = getDisplacement(candidate, deltaX, deltaY);
          r.currentSwipeDirection = candidate;
        }
      } else {
        const direction = r.intendedSwipeDirection;
        const currentDisplacement = getDisplacement(direction, cancelDeltaX, cancelDeltaY);
        if (currentDisplacement > SWIPE_THRESHOLD) {
          r.cancelledSwipe = false;
          r.currentSwipeDirection = direction;
        } else if (
          !(swipeDirections.includes("left") && swipeDirections.includes("right")) &&
          !(swipeDirections.includes("up") && swipeDirections.includes("down")) &&
          r.maxSwipeDisplacement - currentDisplacement >= REVERSE_CANCEL_THRESHOLD
        ) {
          // Mark that a change-of-mind has occurred
          r.cancelledSwipe = true;
        }
      }
      const dampedDelta = applyDirectionalDamping(deltaX, deltaY);
      let newOffsetX = r.initialTransform.x;
      let newOffsetY = r.initialTransform.y;
      const horizontal = swipeDirections.includes("left") || swipeDirections.includes("right");
      const vertical = swipeDirections.includes("up") || swipeDirections.includes("down");
      if (lockedDirection === "horizontal") {
        if (horizontal) newOffsetX += dampedDelta.x;
      } else if (lockedDirection === "vertical") {
        if (vertical) newOffsetY += dampedDelta.y;
      } else {
        if (horizontal) newOffsetX += dampedDelta.x;
        if (vertical) newOffsetY += dampedDelta.y;
      }
      setDragOffset({ x: newOffsetX, y: newOffsetY });
      provider.render();
    });
    el.addEventListener("pointerup", handleSwipeEnd);
    el.addEventListener("pointercancel", handleSwipeEnd);

    el.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!contains(el, document.activeElement)) return;
        store.closeToast(r.id);
      }
    });

    // React's pointermove preventDefault is not enough on iOS.
    el.addEventListener(
      "touchmove",
      (event) => {
        if (r.activePointerId === null || !contains(el, event.target)) return;
        event.preventDefault();
      },
      { passive: false },
    );

    // ToastAction: the toast's actionProps.
    action.addEventListener("click", (event) => toastOf()?.actionProps?.onClick?.(event));

    // ToastClose
    close.addEventListener("click", () => store.closeToast(r.id));
    close.addEventListener("focus", () => {
      r.closeHasFocus = true;
      provider.render();
    });
    close.addEventListener("blur", () => {
      r.closeHasFocus = false;
      provider.render();
    });

    // ToastContent: recalculate the height when the content changes.
    r.observers = [
      new ResizeObserver(() => r.recalculateHeight()),
      new MutationObserver(() => r.recalculateHeight()),
    ];
    return r;
  }

  // ToastContent's layout effect cleanup and ToastRoot's unmount.
  function unmountToast(r) {
    r.observers.forEach((o) => o.disconnect());
    r.dragAbortController?.abort();
    r.el.remove();
  }

  function getDragStyles(r) {
    if (
      !r.isSwiping &&
      r.dragOffset.x === r.initialTransform.x &&
      r.dragOffset.y === r.initialTransform.y &&
      !r.dragDismissed
    ) {
      return { transition: "", transform: "", x: "0px", y: "0px" };
    }
    const deltaX = r.dragOffset.x - r.initialTransform.x;
    const deltaY = r.dragOffset.y - r.initialTransform.y;
    return {
      transition: r.isSwiping ? "none" : "",
      // While swiping, freeze the element at its current visual transform.
      transform: r.isSwiping
        ? `translateX(${r.dragOffset.x}px) translateY(${r.dragOffset.y}px) scale(${r.initialTransform.scale})`
        : "",
      x: `${deltaX}px`,
      y: `${deltaY}px`,
    };
  }

  function setAttr(el, name, value) {
    if (value === undefined || value === null || value === false) el.removeAttribute(name);
    else el.setAttribute(name, value === true ? "" : String(value));
  }

  // Renders one toast like ToastRoot and its parts render from the state.
  function renderToast(provider, r, toast) {
    const { store, portal } = provider;
    const state = store.state;
    const el = r.el;
    const expanded = selectors.expanded(state);
    const domIndex = selectors.toastIndex(state, toast.id);
    const visibleIndex = selectors.toastVisibleIndex(state, toast.id);
    const offsetY = selectors.toastOffsetY(state, toast.id);
    const isHighPriority = toast.priority === "high";

    // ToastIcon
    const iconTemplate = toast.type ? portal.querySelector(`template[data-templ-toast-icon="${toast.type}"]`) : null;
    if (r.iconType !== toast.type || (!r.icon && iconTemplate)) {
      r.icon?.remove();
      r.icon = iconTemplate ? iconTemplate.content.firstElementChild.cloneNode(true) : null;
      if (r.icon) r.content.prepend(r.icon);
      r.iconType = toast.type;
    }

    // ToastTitle and ToastDescription render when they have children.
    r.titleId = toast.title ? r.ownTitleId : undefined;
    if (toast.title) {
      if (!r.title.isConnected) r.titleText.prepend(r.title);
      r.title.id = r.ownTitleId;
      if (r.title.textContent !== String(toast.title)) r.title.textContent = toast.title;
      setAttr(r.title, "data-type", toast.type);
    } else {
      r.title.remove();
    }
    r.descriptionId = toast.description ? r.ownDescriptionId : undefined;
    if (toast.description) {
      if (!r.description.isConnected) r.titleText.append(r.description);
      r.description.id = r.ownDescriptionId;
      if (r.description.textContent !== String(toast.description)) r.description.textContent = toast.description;
      setAttr(r.description, "data-type", toast.type);
    } else {
      r.description.remove();
    }

    // ToastAction renders when the toast's actionProps have children.
    const actionChildren = toast.actionProps?.children;
    if (actionChildren) {
      if (!r.action.isConnected) r.content.insertBefore(r.action, r.close);
      if (r.action.textContent !== String(actionChildren)) r.action.textContent = actionChildren;
      setAttr(r.action, "data-type", toast.type);
    } else {
      r.action.remove();
    }

    // ToastClose
    r.close.setAttribute("aria-hidden", String(!expanded && !r.closeHasFocus));
    setAttr(r.close, "data-type", toast.type);

    // ToastContent
    setAttr(r.content, "data-expanded", expanded);
    setAttr(r.content, "data-behind", visibleIndex > 0);

    // ToastRoot
    el.setAttribute("role", isHighPriority ? "alertdialog" : "dialog");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-modal", "false");
    setAttr(el, "aria-labelledby", r.titleId);
    setAttr(el, "aria-describedby", r.descriptionId);
    setAttr(el, "aria-hidden", isHighPriority && !state.focused ? "true" : undefined);
    setAttr(el, "inert", !!toast.limited);
    const drag = getDragStyles(r);
    el.style.transition = drag.transition;
    el.style.transform = drag.transform;
    el.style.setProperty("--toast-swipe-movement-x", drag.x);
    el.style.setProperty("--toast-swipe-movement-y", drag.y);
    el.style.setProperty("--toast-index", String(toast.transitionStatus === "ending" ? domIndex : visibleIndex));
    el.style.setProperty("--toast-offset-y", `${offsetY}px`);
    if (toast.height) el.style.setProperty("--toast-height", `${toast.height}px`);
    else el.style.removeProperty("--toast-height");
    setAttr(el, "data-starting-style", toast.transitionStatus === "starting");
    setAttr(el, "data-ending-style", toast.transitionStatus === "ending");
    setAttr(el, "data-expanded", expanded);
    setAttr(el, "data-limited", !!toast.limited);
    setAttr(el, "data-type", toast.type);
    setAttr(el, "data-swiping", r.isSwiping);
    setAttr(el, "data-swipe-direction", r.currentSwipeDirection);
  }

  // ----- Provider and Viewport ----------------------------------------------

  function createProvider(viewport) {
    const portal = viewport.parentElement;
    const provider = { portal, viewport, toasts: new Map() };
    const store = new ToastStore(
      {
        timeout: parseInt(viewport.getAttribute("data-templ-timeout"), 10) || 5000,
        limit: parseInt(viewport.getAttribute("data-templ-limit"), 10) || 3,
        viewport,
        toasts: [],
        hovering: false,
        focused: false,
        isWindowFocused: true,
        prevFocusElement: null,
      },
      () => provider.render(),
    );
    provider.store = store;

    const windowFocusTimeout = createTimeout();
    let handlingFocusGuard = false;
    let markedReadyForMouseLeave = false;
    let touchActive = false;
    let hadTransitioningToasts = false;
    let listening = false;
    const guards = { outside: null, before: null, after: null };
    let alerts = null;

    function handleFocusGuard(event) {
      handlingFocusGuard = true;
      // Coming off the container, move to the first toast that can hold focus.
      if (event.relatedTarget === viewport) {
        const firstFocusableToast = store.state.toasts.find((t) => t.transitionStatus !== "ending" && !t.limited);
        if (firstFocusableToast) firstFocusableToast.ref?.current?.focus();
        else store.restoreFocusToPrevElement();
      } else {
        store.restoreFocusToPrevElement();
      }
    }

    function flushMouseLeave() {
      const hasEndingToasts = store.state.toasts.some((t) => t.transitionStatus === "ending");
      if (hasEndingToasts || touchActive || !markedReadyForMouseLeave) return;
      if (store.state.isWindowFocused) store.resumeTimers();
      markedReadyForMouseLeave = false;
      store.setHovering(false);
    }

    function handleMouseEnter() {
      store.pauseTimers();
      markedReadyForMouseLeave = false;
      if (!store.state.hovering) store.setHovering(true);
    }

    function resumeTimersIfWindowFocused() {
      if (store.state.isWindowFocused) store.resumeTimers();
    }

    function handleFocus() {
      if (handlingFocusGuard) {
        handlingFocusGuard = false;
        return;
      }
      if (store.state.focused) return;
      // Only set focused when the active element is focus-visible.
      if (isFocusVisible(document.activeElement)) {
        store.setFocused(true);
        store.pauseTimers();
      }
    }

    viewport.addEventListener("mouseenter", handleMouseEnter);
    viewport.addEventListener("mousemove", handleMouseEnter);
    viewport.addEventListener("mouseleave", () => {
      const hasEndingToasts = store.state.toasts.some((t) => t.transitionStatus === "ending");
      if (hasEndingToasts || touchActive) {
        // Wait until the transitions have settled or the touch ends.
        markedReadyForMouseLeave = true;
      } else {
        resumeTimersIfWindowFocused();
        store.setHovering(false);
      }
    });
    viewport.addEventListener("focusin", handleFocus);
    viewport.addEventListener("click", handleFocus);
    viewport.addEventListener("focusout", (event) => {
      if (!store.state.focused || contains(viewport, event.relatedTarget)) return;
      store.setFocused(false);
      resumeTimersIfWindowFocused();
    });
    viewport.addEventListener("keydown", (event) => {
      if (event.key === "Tab" && event.shiftKey && event.target === viewport) {
        event.preventDefault();
        store.restoreFocusToPrevElement();
        store.resumeTimers();
      }
    });
    viewport.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "touch") touchActive = true;
    });
    const handlePointerEnd = (event) => {
      if (event.pointerType !== "touch") return;
      touchActive = false;
      flushMouseLeave();
    };
    viewport.addEventListener("pointerup", handlePointerEnd);
    viewport.addEventListener("pointercancel", handlePointerEnd);

    // Listen globally for F6 so we can force-focus the viewport.
    function handleF6(event) {
      if (selectors.isEmpty(store.state)) return;
      if (event.key === "F6" && event.target !== viewport) {
        event.preventDefault();
        store.setPrevFocusElement(document.activeElement);
        viewport.focus({ preventScroll: true });
        store.pauseTimers();
        store.setFocused(true);
      }
    }
    window.addEventListener("keydown", handleF6);

    // The window and document listeners live while there are toasts.
    function handleWindowBlur(event) {
      if (event.target !== window) return;
      store.setIsWindowFocused(false);
      store.pauseTimers();
    }
    function handleWindowFocus(event) {
      if (event.relatedTarget) return;
      const target = event.target;
      const activeEl = document.activeElement;
      if (target === window || !contains(viewport, target) || !isFocusVisible(activeEl)) store.resumeTimers();
      // Wait for the handleFocus event to fire.
      windowFocusTimeout.start(0, () => store.setIsWindowFocused(true));
    }
    function setListening(next) {
      if (next === listening) return;
      listening = next;
      const method = next ? "addEventListener" : "removeEventListener";
      window[method]("blur", handleWindowBlur, true);
      window[method]("focus", handleWindowFocus, true);
      document[method]("pointerdown", store.handleDocumentPointerDown, true);
    }

    function renderViewport() {
      const state = store.state;
      const isEmpty = selectors.isEmpty(state);
      setListening(!isEmpty);
      setAttr(viewport, "data-expanded", selectors.expanded(state));
      const frontmostHeight = state.toasts[0]?.height ?? 0;
      if (frontmostHeight) viewport.style.setProperty("--toast-frontmost-height", `${frontmostHeight}px`);
      else viewport.style.removeProperty("--toast-frontmost-height");

      // The focus guards around and inside the viewport.
      const showGuards = !isEmpty && !!state.prevFocusElement;
      const { createFocusGuard } = window.templ.focusManager;
      if (showGuards && !guards.outside) {
        guards.outside = createFocusGuard(null, handleFocusGuard);
        guards.before = createFocusGuard(null, handleFocusGuard);
        guards.after = createFocusGuard(null, handleFocusGuard);
        portal.insertBefore(guards.outside, viewport);
      } else if (!showGuards && guards.outside) {
        Object.keys(guards).forEach((k) => {
          guards[k].remove();
          guards[k] = null;
        });
      }

      // High priority toasts announce through a visually hidden alert.
      const highPriorityToasts = state.toasts.filter((t) => t.priority === "high");
      if (!state.focused && highPriorityToasts.length > 0) {
        if (!alerts) {
          alerts = document.createElement("div");
          alerts.style.cssText =
            "clip-path:inset(50%);overflow:hidden;white-space:nowrap;border:0;padding:0;width:1px;height:1px;margin:-1px;position:fixed;top:0;left:0";
        }
        if (alerts.previousElementSibling !== viewport) viewport.after(alerts);
        alerts.replaceChildren(
          ...highPriorityToasts.map((t) => {
            const alert = document.createElement("div");
            alert.setAttribute("role", "alert");
            alert.setAttribute("aria-atomic", "true");
            const titleEl = document.createElement("div");
            titleEl.textContent = t.title ?? "";
            const descriptionEl = document.createElement("div");
            descriptionEl.textContent = t.description ?? "";
            alert.append(titleEl, descriptionEl);
            return alert;
          }),
        );
      } else if (alerts) {
        alerts.remove();
      }
    }

    // ToastList: keyed by toast id, in the store's order.
    function renderList() {
      const state = store.state;
      const ids = new Set(state.toasts.map((t) => t.id));
      provider.toasts.forEach((r, id) => {
        if (ids.has(id)) return;
        unmountToast(r);
        provider.toasts.delete(id);
      });
      const mounted = [];
      const desired = state.toasts.map((toast) => {
        let r = provider.toasts.get(toast.id);
        if (!r) {
          r = mountToast(provider, toast);
          provider.toasts.set(toast.id, r);
          mounted.push(r);
        }
        renderToast(provider, r, toast);
        return r.el;
      });
      if (guards.before) desired.unshift(guards.before);
      if (guards.after) desired.push(guards.after);
      let next = viewport.firstChild;
      desired.forEach((node) => {
        if (node === next) next = next.nextSibling;
        else viewport.insertBefore(node, next);
      });
      return mounted;
    }

    function renderOnce() {
      renderViewport();
      const mounted = renderList();
      // useOpenChangeComplete: an ending toast is removed once its exit
      // animations finished.
      provider.toasts.forEach((r, id) => {
        const toast = selectors.toast(store.state, id);
        if (toast?.transitionStatus === "ending" && !r.ending) {
          r.ending = true;
          window.templ.transition.animationsFinished(r.el, () => {
            if (selectors.toast(store.state, id)?.transitionStatus === "ending") store.removeToast(id);
          });
        }
      });
      // ToastContent's layout effect and observers.
      mounted.forEach((r) => {
        r.recalculateHeight();
        r.observers[0].observe(r.content);
        r.observers[1].observe(r.content, { childList: true, subtree: true, characterData: true });
      });
      const hasTransitioningToasts = store.state.toasts.some((t) => t.transitionStatus === "ending");
      if (hasTransitioningToasts !== hadTransitioningToasts) {
        hadTransitioningToasts = hasTransitioningToasts;
        flushMouseLeave();
      }
    }

    // A store update renders after the code that updated it, like React
    // renders after an event handler and runs the layout effects then.
    let scheduled = false;
    let unmounted = false;
    provider.render = () => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!unmounted) renderOnce();
      });
    };

    // subscribeToToastManager
    const unsubscribe = toastManager[" subscribe"](({ action, options }) => {
      const id = options.id;
      if (action === "promise" && options.promise) store.promiseToast(options.promise, options);
      else if (action === "update" && id) store.updateToast(id, options);
      else if (action === "close") store.closeToast(id);
      else store.addToast(options);
    });

    // The cleanups of every effect above and of each toast, React's unmount
    // of the provider with its viewport.
    provider.destroy = () => {
      unmounted = true;
      unsubscribe();
      store.clearTimers();
      windowFocusTimeout.clear();
      setListening(false);
      window.removeEventListener("keydown", handleF6);
      provider.toasts.forEach(unmountToast);
      provider.toasts.clear();
    };
    return provider;
  }

  const toastManager = createToastManager();

  window.templ.lifecycle.register(VIEWPORT, {
    init(viewport) {
      viewport._templToastProvider = createProvider(viewport);
    },
    destroy(viewport) {
      viewport._templToastProvider?.destroy();
      viewport._templToastProvider = null;
    },
  });

  // The server side toast request: toastManager.add with its options.
  window.templ.lifecycle.register("[data-templ-toast]", {
    init(stub) {
      const options = {};
      const title = stub.getAttribute("data-templ-title");
      const description = stub.getAttribute("data-templ-description");
      const type = stub.getAttribute("data-templ-type");
      const timeout = parseInt(stub.getAttribute("data-templ-timeout"), 10);
      if (title) options.title = title;
      if (description) options.description = description;
      if (type) options.type = type;
      if (timeout) options.timeout = timeout;
      stub.remove();
      toastManager.add(options);
    },
  });

  // shadcn's toast export: the toast manager.
  window.templ = window.templ || {};
  window.templ.toast = toastManager;
})();

// components/tooltip/tooltip.js
(function () {
  const CONTENT = '[data-slot="tooltip-content"]';
  // Base UI's TooltipTrigger identifier; a disabled trigger renders
  // data-trigger-disabled instead, so it never opens.
  const TRIGGER = "[data-base-ui-tooltip-trigger]";

  // shadcn's TooltipPrimitive.Arrow has no slot; Base UI renders it
  // aria-hidden as the popup's last child.
  function arrowOf(content) {
    return content.querySelector(':scope > [aria-hidden="true"]:last-child');
  }

  // Base UI's TooltipPositioner, the popup's parent: it is portaled and
  // positioned and renders the open state.
  function positionerOf(content) {
    return content.parentElement;
  }

  function statusOf(content) {
    return { positioner: positionerOf(content), parts: [content], stateParts: [arrowOf(content)] };
  }

  function contentFor(trigger) {
    return document.getElementById(trigger.getAttribute("data-templ-tooltip-trigger"));
  }

  function triggerFor(content) {
    return document.querySelector(
      '[data-templ-tooltip-trigger="' + content.id + '"]',
    );
  }

  // The positioner's parent is the portal node, which moves to <body>
  // (shadcn portals it the same way).
  function portalNodeOf(content) {
    return positionerOf(content).parentElement;
  }

  // TooltipPortal mounts with the popup.
  function portal(content) {
    const node = portalNodeOf(content);
    window.templ.portal.render(node);
    node.hidden = false;
  }

  // TooltipPositioner: useAnchorPositioning with the popup collision
  // avoidance, while the tooltip is mounted.
  function startAutoPositioning(content, trigger) {
    stopAutoPositioning(content);
    const positioner = positionerOf(content);
    const arrow = arrowOf(content);
    const positioning = window.templ.anchorPositioning.useAnchorPositioning({
      anchor: trigger,
      positioner,
      parts: [positioner, content, arrow],
      arrow,
      side: positioner.getAttribute("data-templ-side") || "top",
      align: positioner.getAttribute("data-templ-align") || "center",
      sideOffset: parseFloat(positioner.getAttribute("data-templ-side-offset")) || 0,
      alignOffset: parseFloat(positioner.getAttribute("data-templ-align-offset")) || 0,
    });
    content._templPositionCleanup = positioning.cleanup;
    return positioning.positioned;
  }

  function stopAutoPositioning(content) {
    if (!content._templPositionCleanup) return;
    content._templPositionCleanup();
    content._templPositionCleanup = null;
  }

  // ----- TooltipProvider -----------------------------------------------------

  // shadcn's layout wraps the page in TooltipProvider (delay 0), Base UI's
  // FloatingDelayGroup with its 400 ms timeout: a tooltip that opens while
  // another one is open, or within the timeout after it closed, opens in the
  // instant phase, and the other closes at once.
  const GROUP_TIMEOUT = 400;
  const group = { current: null, timer: null };

  // TooltipRoot's instantType: "delay" in the instant phase, or while closing
  // because another tooltip opened; else the open change's, "focus" for a
  // focus open, "dismiss" for a press or Escape, none for hover. Positioner,
  // popup and arrow render it as data-instant.
  function setInstantType(content, open, reason) {
    if (open && reason === "trigger-focus") content._templInstantType = "focus";
    else if (!open && (reason === "trigger-press" || reason === "escape-key")) content._templInstantType = "dismiss";
    else if (reason === "trigger-hover") content._templInstantType = undefined;
    content._templCloseReason = open ? null : reason ?? null;
    renderInstant(content);
  }

  function renderInstant(content) {
    const delay = content._templEnding ? content._templCloseReason === "none" : !!content._templInstantPhase;
    const type = delay ? "delay" : content._templInstantType;
    [positionerOf(content), content, arrowOf(content)].forEach((el) => {
      if (!el) return;
      if (type) el.setAttribute("data-instant", type);
      else el.removeAttribute("data-instant");
    });
  }

  function setInstantPhase(content, on) {
    content._templInstantPhase = on;
    renderInstant(content);
  }

  // The group's open side: this tooltip becomes the current one.
  function joinGroup(content) {
    clearTimeout(group.timer);
    const previous = group.current;
    group.current = content;
    if (previous && previous !== content) {
      setInstantPhase(content, true);
      setInstantPhase(previous, true);
      requestOpenChange(triggerFor(previous), false, { reason: "none" });
    } else {
      setInstantPhase(content, false);
    }
  }

  // The group's close side: the current tooltip ends the instant phase after
  // the timeout, unless another one opened meanwhile.
  function leaveGroup(content) {
    if (group.current !== content) return;
    setInstantPhase(content, false);
    clearTimeout(group.timer);
    group.timer = setTimeout(() => {
      if (group.current !== content || content._templOpen) return;
      group.current = null;
    }, GROUP_TIMEOUT);
  }

  // ----- open / close ----------------------------------------------------------

  // details { reason, event } of the change, for the hover interaction.
  function open(trigger, details = {}) {
    // A disabled trigger (Base UI data-trigger-disabled) never opens, e.g.
    // the sidebar's menu tooltips while it is expanded.
    if (trigger.hasAttribute("data-trigger-disabled")) return;
    const content = contentFor(trigger);
    if (!content) return;
    content._templOpen = true;
    content._templOpenEventType = details.event?.type ?? null;
    content._templEnding = false;
    setInstantType(content, true, details.reason);
    joinGroup(content);
    portal(content);
    positionerOf(content).hidden = false;
    // TooltipRoot's useDismiss: a press on the trigger closes (closeOnClick).
    content._templDismiss ??= window.templ.dismiss.useDismiss({
      floating: positionerOf(content),
      reference: trigger,
      referencePress: true,
      onOpenChange: (open, reason, event) => requestOpenChange(trigger, open, { reason, event }),
    });
    emitOpenChange(content, true, details.reason);

    // Positioned first, then the enter animation plays in place.
    startAutoPositioning(content, trigger).then(() => {
      if (positionerOf(content).hidden) return; // closed meanwhile
      window.templ.transition.open(statusOf(content));
      trigger.setAttribute("data-popup-open", "");
    });
  }

  function close(content, details = {}) {
    if (positionerOf(content).hidden) return;
    content._templOpen = false;
    content._templOpenEventType = null;
    content._templEnding = true;
    setInstantType(content, false, details.reason);
    leaveGroup(content);
    emitOpenChange(content, false, details.reason);
    content._templDismiss?.();
    content._templDismiss = null;
    // Positioned until it unmounts, like Base UI.
    window.templ.transition.close(statusOf(content), content, () => {
      stopAutoPositioning(content);
      positionerOf(content).hidden = true;
      portalNodeOf(content).hidden = true;
      content._templEnding = false;
      content._templInstantPhase = false;
      renderInstant(content);
    });
    const trigger = triggerFor(content);
    if (trigger) trigger.removeAttribute("data-popup-open");
  }

  function requestOpenChange(trigger, nextOpen, details) {
    if (!trigger) return false;
    const content = contentFor(trigger);
    if (!content || !!content._templOpen === nextOpen) return false;
    const accepted = content.dispatchEvent(
      new CustomEvent("tooltip-open-change", {
        bubbles: true,
        cancelable: true,
        detail: { open: nextOpen },
      }),
    );
    if (!accepted || content.hasAttribute("data-templ-open")) return false;
    if (nextOpen) open(trigger, details);
    else close(content, details);
    return true;
  }

  // TooltipTrigger's useHoverReferenceInteraction and TooltipPopup's
  // useHoverFloatingInteraction. The delay is shadcn's TooltipProvider
  // default of 0, the popup is hoverable through safePolygon.
  function startHover(content, trigger) {
    const hover = window.templ.hover;
    const positioner = positionerOf(content);
    content._templHover = hover.createHoverInteraction({
      isOpen: () => !!content._templOpen,
      onOpenChange: (open, reason, event) => requestOpenChange(trigger, open, { reason, event }),
      openEventType: () => content._templOpenEventType ?? null,
      domReference: () => trigger,
      floating: () => (positioner.hidden ? null : positioner),
      placement: () => positioner.getAttribute("data-side") || "top",
      triggers: () => [trigger],
      parentFloating: () => null,
    });
    const isClosing = () => window.templ.transition.isEnding(content);
    content._templHoverCleanups = [
      hover.useHoverReferenceInteraction(trigger, content._templHover, {
        mouseOnly: true,
        move: false,
        handleClose: hover.safePolygon(),
        restMs: 0,
        delay: { close: 0 },
        isClosing,
      }),
      hover.useHoverFloatingInteraction(content._templHover, { closeDelay: 0 }),
    ];
    // TooltipTrigger's useFocus.
    content._templFocusOpen = window.templ.focus.useFocus(trigger, content._templHover.context);
    // TooltipTrigger's onPointerDown and onClick: with closeOnClick a press
    // cancels a pending open (cancelPendingOpen).
    const cancelPendingOpen = () => {
      if (!content._templOpen) emitOpenChange(content, false, "trigger-press");
    };
    trigger.addEventListener("pointerdown", cancelPendingOpen);
    trigger.addEventListener("click", cancelPendingOpen);
    content._templHoverCleanups.push(() => {
      trigger.removeEventListener("pointerdown", cancelPendingOpen);
      trigger.removeEventListener("click", cancelPendingOpen);
    });
  }

  // The store's openchange event, for the trigger's interactions.
  function emitOpenChange(content, open, reason) {
    content._templHover?.openChange(open, reason);
    content._templFocusOpen?.openChange(open, reason);
  }

  function stopHover(content) {
    content._templFocusOpen?.cleanup();
    content._templFocusOpen = null;
    content._templHoverCleanups?.forEach((cleanup) => cleanup());
    content._templHoverCleanups = null;
    content._templHover?.dispose();
    content._templHover = null;
  }

  // ----- events -------------------------------------------------------------

  // Content stays in its hidden portal node until it opens. It unmounts with
  // its portal owner: a portaled one is removed from <body> then.
  window.templ.lifecycle.register(CONTENT, {
    init(content) {
      const trigger = triggerFor(content);
      if (!trigger) return;
      startHover(content, trigger);
      // Server-side open state (Base UI open or defaultOpen).
      if (content.getAttribute("data-templ-open") === "true" || content.hasAttribute("data-templ-default-open")) {
        open(trigger);
      }
    },
    destroy(content) {
      stopHover(content);
      stopAutoPositioning(content);
      content._templDismiss?.();
      // A morph that took out only the content left its portal node to the
      // new content.
      if (content.parentElement) window.templ.portal.remove(portalNodeOf(content));
    },
  });
})();


// Text is centred once, by the font's own metrics in styles/fonts.css. A label, icon or box pushed by
// a pixel or two looks right alone and wrong beside everything else, so it is refused here.
import stylelint from 'stylelint';

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

export const ruleName = 'pixb/no-text-nudge';
export const messages = ruleMessages(ruleName, {
  rejected: 'Do not nudge text or icons into line: centre them with flex or grid (see fonts.css).',
});

const LARGEST_NUDGE = 3;

function pixels(value) {
  const match = /^(-?\d*\.?\d+)(px)?$/.exec(value ?? '');
  if (!match || (!match[2] && Number(match[1]) !== 0)) return null;
  return Number(match[1]);
}

function isNudge(distance) {
  return distance !== 0 && Math.abs(distance) <= LARGEST_NUDGE;
}

function isRelative(rule) {
  return rule.nodes.some((node) => node.prop === 'position' && node.value === 'relative');
}

// The top and bottom of a padding, when both are plain pixels.
function lopsidedPadding(value) {
  const sides = value.trim().split(/\s+/);
  if (sides.length < 3) return false;
  const top = pixels(sides[0]);
  const bottom = pixels(sides[2]);
  return top !== null && bottom !== null && isNudge(top - bottom);
}

function nudges(decl) {
  const prop = decl.prop.toLowerCase();
  if (prop === 'padding') return lopsidedPadding(decl.value);
  if (!/^(top|bottom|inset-block-(start|end))$/.test(prop)) return false;
  const distance = pixels(decl.value);
  return distance !== null && isNudge(distance) && isRelative(decl.parent);
}

const rule = (primary) => (root, result) => {
  if (!validateOptions(result, ruleName, { actual: primary })) return;
  root.walkDecls((decl) => {
    if (decl.parent?.type !== 'rule' || !nudges(decl)) return;
    report({ result, ruleName, message: messages.rejected, node: decl, word: decl.value });
  });
};
rule.ruleName = ruleName;
rule.messages = messages;

export default createPlugin(ruleName, rule);

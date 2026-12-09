// No query loads "everything". findMany needs a top-level take,
// or a disable comment explaining why the list stays small.
const boundedFindMany = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      unbounded:
        'findMany needs a take limit, or a disable comment explaining why the list stays small.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type !== 'MemberExpression' || callee.property.name !== 'findMany') return;
        const [options] = node.arguments;
        const bounded =
          options?.type === 'ObjectExpression' &&
          options.properties.some(
            (property) =>
              property.type === 'Property' &&
              !property.computed &&
              (property.key.name === 'take' || property.key.value === 'take'),
          );
        if (!bounded) context.report({ node, messageId: 'unbounded' });
      },
    };
  },
};

// A standard button (the .button, .primary-button, .icon-button or .text-button
// look) is always one of the shared components in components/ui/ShelfButtons.tsx, which carry its
// motion. A bespoke interactive surface with its own class (a tile, the favorite heart, a menu
// option) may stay a native button.
const standardClass = /^(button|primary-button|icon-button|text-button)$/;

function staticClassNames(node) {
  if (!node) return [];
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' ? node.value.split(/\s+/) : [];
    case 'JSXExpressionContainer':
      return staticClassNames(node.expression);
    case 'TemplateLiteral':
      return [
        ...node.quasis.flatMap((quasi) => quasi.value.cooked.split(/\s+/)),
        ...node.expressions.flatMap(staticClassNames),
      ];
    case 'ConditionalExpression':
      return [...staticClassNames(node.consequent), ...staticClassNames(node.alternate)];
    case 'LogicalExpression':
      return [...staticClassNames(node.left), ...staticClassNames(node.right)];
    default:
      return [];
  }
}

const sharedButtons = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      native:
        'Use ActionButton, IconButton or TextButton from components/ui/ShelfButtons instead of a native button with the {{name}} look.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'button') return;
        const className = node.attributes.find(
          (attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'className',
        );
        const name = staticClassNames(className?.value).find((token) => standardClass.test(token));
        if (name) context.report({ node, messageId: 'native', data: { name: `.${name}` } });
      },
    };
  },
};

export default { rules: { 'bounded-find-many': boundedFindMany, 'shared-buttons': sharedButtons } };

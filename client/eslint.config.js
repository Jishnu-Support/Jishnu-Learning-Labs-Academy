import js from '@eslint/js';
import globals from 'globals';
import hooks from 'eslint-plugin-react-hooks';
import refresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

const navigationRules = {
  rules: {
    'navigation-target-rel': {
      meta: { type: 'problem', docs: { description: 'Require noopener noreferrer on links that open a new tab' } },
      create(context) {
        return {
          JSXOpeningElement(node) {
            let target;
            let rel;
            for (const attribute of node.attributes) {
              if (attribute.type !== 'JSXAttribute' || typeof attribute.name?.name !== 'string') continue;
              if (attribute.name.name === 'target' && attribute.value?.type === 'Literal') target = attribute.value.value;
              if (attribute.name.name === 'target' && attribute.value?.type === 'JSXExpressionContainer' && attribute.value.expression?.type === 'Literal') target = attribute.value.expression.value;
              if (attribute.name.name === 'rel' && attribute.value?.type === 'Literal') rel = attribute.value.value;
              if (attribute.name.name === 'rel' && attribute.value?.type === 'JSXExpressionContainer' && attribute.value.expression?.type === 'Literal') rel = attribute.value.expression.value;
            }
            if (target !== '_blank') return;
            const values = typeof rel === 'string' ? rel.toLowerCase().split(/\s+/) : [];
            if (!values.includes('noopener') || !values.includes('noreferrer')) {
              context.report({ node, message: 'Links with target="_blank" must include rel="noopener noreferrer".' });
            }
          },
        };
      },
    },
  },
};

export default tseslint.config(
  { ignores: ['dist', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'], languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': hooks, 'react-refresh': refresh, navigation: navigationRules },
    rules: { ...hooks.configs.recommended.rules, 'react-refresh/only-export-components': ['warn', { allowConstantExport: true }], 'navigation/navigation-target-rel': 'error' },
  },
);

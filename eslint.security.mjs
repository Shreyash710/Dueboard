import nextTypeScript from "eslint-config-next/typescript"

// Use Next's compatible parser even when npm nests its TypeScript dependencies.
const parser = nextTypeScript.find(config => config.languageOptions?.parser)?.languageOptions.parser
if (!parser) throw new Error("Next.js ESLint configuration is missing its TypeScript parser")

export default [{
  files:["app/**/*.{ts,tsx}","extension/*.js","worker/**/*.ts","public/*.js"],
  ignores:["extension/inert.js","extension/dashboard.js","public/*.min.js"],
  languageOptions:{parser,parserOptions:{ecmaFeatures:{jsx:true}}},
  rules:{
    "no-eval":"error","no-implied-eval":"error","no-new-func":"error",
    "no-script-url":"error","no-proto":"error","no-extend-native":"error",
    "no-restricted-syntax":["error",
      "AssignmentExpression[left.property.name='innerHTML']",
      "AssignmentExpression[left.property.name='outerHTML']",
      "CallExpression[callee.property.name='insertAdjacentHTML']",
      "JSXAttribute[name.name='dangerouslySetInnerHTML']"]
  }
}]

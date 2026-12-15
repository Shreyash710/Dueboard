import parser from "@typescript-eslint/parser"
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

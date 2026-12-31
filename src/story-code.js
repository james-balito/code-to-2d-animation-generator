import { getShotTiming } from "./animation-timing.js";

const assignmentPattern = /^\s*(?:(?:export\s+)?(?:const|let|var)\s+STORY\s*=|(?:window\.)?STORY\s*=)/i;

class StoryLiteralParser {
  constructor(source, position) {
    this.source = source;
    this.position = position;
  }

  parse() {
    const value = this.parseValue();
    this.skipWhitespace();
    if (this.source[this.position] === ";") this.position += 1;
    this.skipWhitespace();
    if (this.position !== this.source.length) this.fail("Unexpected content after the STORY object.");
    return value;
  }

  parseValue() {
    this.skipWhitespace();
    const char = this.source[this.position];
    if (char === "{") return this.parseObject();
    if (char === "[") return this.parseArray();
    if (char === "'" || char === '"') return this.parseString();

    const remaining = this.source.slice(this.position);
    const number = remaining.match(/^-?(?:(?:0|[1-9]\d*)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/);
    if (number) {
      this.position += number[0].length;
      return Number(number[0]);
    }

    const identifier = remaining.match(/^[A-Za-z_$][\w$]*/);
    if (identifier) {
      this.position += identifier[0].length;
      if (identifier[0] === "true") return true;
      if (identifier[0] === "false") return false;
      if (identifier[0] === "null") return null;
    }
    this.fail("Only strings, numbers, booleans, arrays, and object literals are supported.");
  }

  parseObject() {
    const object = Object.create(null);
    this.position += 1;
    this.skipWhitespace();
    if (this.consume("}")) return object;

    while (this.position < this.source.length) {
      this.skipWhitespace();
      const keyChar = this.source[this.position];
      const key = keyChar === "'" || keyChar === '"' ? this.parseString() : this.parseIdentifier();
      if (key === "__proto__" || key === "prototype" || key === "constructor") {
        this.fail(`The "${key}" property is not supported.`);
      }
      this.skipWhitespace();
      if (!this.consume(":")) this.fail("Expected a colon after an object key.");
      object[key] = this.parseValue();
      this.skipWhitespace();
      if (this.consume("}")) return object;
      if (!this.consume(",")) this.fail("Expected a comma or closing brace in an object.");
      this.skipWhitespace();
      if (this.consume("}")) return object;
    }
    this.fail("The STORY object is missing a closing brace.");
  }

  parseArray() {
    const array = [];
    this.position += 1;
    this.skipWhitespace();
    if (this.consume("]")) return array;

    while (this.position < this.source.length) {
      array.push(this.parseValue());
      this.skipWhitespace();
      if (this.consume("]")) return array;
      if (!this.consume(",")) this.fail("Expected a comma or closing bracket in an array.");
      this.skipWhitespace();
      if (this.consume("]")) return array;
    }
    this.fail("The STORY array is missing a closing bracket.");
  }

  parseString() {
    const quote = this.source[this.position];
    this.position += 1;
    let result = "";
    while (this.position < this.source.length) {
      const char = this.source[this.position];
      this.position += 1;
      if (char === quote) return result;
      if (char !== "\\") {
        result += char;
        continue;
      }

      if (this.position >= this.source.length) this.fail("Unterminated escape sequence in a string.");
      const escaped = this.source[this.position];
      this.position += 1;
      const escapes = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0" };
      if (Object.hasOwn(escapes, escaped)) {
        result += escapes[escaped];
      } else if (escaped === "u") {
        const code = this.source.slice(this.position, this.position + 4);
        if (!/^[\da-f]{4}$/i.test(code)) this.fail("Invalid Unicode escape in a string.");
        result += String.fromCharCode(parseInt(code, 16));
        this.position += 4;
      } else if (escaped === "\n") {
        continue;
      } else if (escaped === "\r") {
        if (this.source[this.position] === "\n") this.position += 1;
      } else {
        result += escaped;
      }
    }
    this.fail("Unterminated string in the STORY object.");
  }

  parseIdentifier() {
    const match = this.source.slice(this.position).match(/^[A-Za-z_$][\w$]*/);
    if (!match) this.fail("Expected an object key.");
    this.position += match[0].length;
    return match[0];
  }

  skipWhitespace() {
    while (this.position < this.source.length) {
      const rest = this.source.slice(this.position);
      const whitespace = rest.match(/^\s+/);
      if (whitespace) {
        this.position += whitespace[0].length;
      } else if (rest.startsWith("//")) {
        const newline = this.source.indexOf("\n", this.position + 2);
        this.position = newline === -1 ? this.source.length : newline + 1;
      } else if (rest.startsWith("/*")) {
        const end = this.source.indexOf("*/", this.position + 2);
        if (end === -1) this.fail("Unterminated comment in the STORY object.");
        this.position = end + 2;
      } else {
        break;
      }
    }
  }

  consume(expected) {
    if (this.source[this.position] !== expected) return false;
    this.position += 1;
    return true;
  }

  fail(message) {
    throw new SyntaxError(`${message} (character ${this.position + 1})`);
  }
}

export function parseStoryCode(source) {
  const assignment = source.match(assignmentPattern);
  const isObjectLiteral = /^\s*\{[\s\S]*\bshots\s*:/.test(source);
  if (!assignment && !isObjectLiteral) return null;

  const start = assignment ? source.indexOf("{", assignment[0].length) : source.indexOf("{");
  if (start < 0) throw new SyntaxError("Couldn't find the opening brace of the STORY object.");

  const story = new StoryLiteralParser(source, start).parse();
  if (!story || typeof story !== "object" || Array.isArray(story)) {
    throw new SyntaxError("STORY must be an object.");
  }
  if (!Array.isArray(story.shots) || story.shots.length === 0) {
    throw new SyntaxError("STORY needs a non-empty shots array.");
  }
  if (story.cast !== undefined && (!story.cast || typeof story.cast !== "object" || Array.isArray(story.cast))) {
    throw new SyntaxError("STORY cast must be an object.");
  }
  if (story.cast) {
    for (const [name, character] of Object.entries(story.cast)) {
      if (!character || typeof character !== "object" || Array.isArray(character)) {
        throw new SyntaxError(`Cast entry "${name}" must be an object.`);
      }
    }
  }
  story.shots.forEach((shot, index) => {
    if (!shot || typeof shot !== "object" || Array.isArray(shot) || typeof shot.say !== "string" || !shot.say.trim()) {
      throw new SyntaxError(`Shot ${index + 1} needs a non-empty say string.`);
    }
    try {
      getShotTiming(shot);
    } catch (error) {
      throw new SyntaxError(`Shot ${index + 1} has invalid timing: ${error.message}`);
    }
    for (const field of ["chars", "gamit"]) {
      if (shot[field] !== undefined && !Array.isArray(shot[field])) {
        throw new SyntaxError(`Shot ${index + 1} ${field} must be an array.`);
      }
    }
    for (const character of shot.chars || []) {
      if (!character || typeof character !== "object" || Array.isArray(character)) {
        throw new SyntaxError(`Shot ${index + 1} characters must be objects.`);
      }
    }
    for (const prop of shot.gamit || []) {
      if (!prop || typeof prop !== "object" || Array.isArray(prop)) {
        throw new SyntaxError(`Shot ${index + 1} props must be objects.`);
      }
    }
  });
  return story;
}

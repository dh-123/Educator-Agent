import type en from "../messages/en.json";
import type zh from "../messages/zh.json";

// 编译期检查：en.json 和 zh.json 的键必须完全一致（包括嵌套的键）。
// 原理：两个类型互相可赋值，说明双方都不缺键；任意一边多了或少了键，
// `pnpm build`（以及编辑器里的类型检查）都会在这里报错。

type SameShape<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AssertTrue<T extends true> = T;

export type MessagesKeysMatch = AssertTrue<SameShape<typeof en, typeof zh>>;

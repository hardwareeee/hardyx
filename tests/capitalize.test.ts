import { capitalize } from "../src/utils/capitalize";

test("capitalize", () => {
  expect(capitalize("hello")).toEqual("Hello");
});

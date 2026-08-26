// The action layer calls revalidatePath, which only resolves inside Next's
// bundler. Aliased to this no-op so the test can drive the real actions.
export const revalidatePath = (_path: string) => {};
export const revalidateTag = (_tag: string) => {};

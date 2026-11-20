// 演示素材：按来源指纹增量更新文档，不调用真实模型。
export async function syncDocuments(current, previous, tools) {
  const changed = Object.keys(current).filter(key => current[key] !== previous[key]);
  if (!changed.length) return { status: 'unchanged' };
  const generated = await tools.render(changed);
  if (await tools.hasConflicts(generated)) return { status: 'review' };
  await tools.check(generated);
  await tools.save(generated);
  return { status: 'updated' };
}

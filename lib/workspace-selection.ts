type CatalogProduct = {id: string; archived?: boolean};

export function selectInitialWorkspaceProduct(
  catalog: CatalogProduct[],
  urlProduct: string,
  savedProduct: string,
) {
  const visible = catalog.filter((product) => !product.archived);
  return visible.find((product) => product.id === urlProduct)?.id
    ?? visible.find((product) => product.id === savedProduct)?.id
    ?? visible[0]?.id
    ?? "";
}

export function selectRefreshedWorkspaceProduct(catalog: CatalogProduct[], current: string) {
  return catalog.some((product) => product.id === current)
    ? current
    : catalog.find((product) => !product.archived)?.id ?? "";
}

export function workspaceProductUrl(href: string, productId: string) {
  const url = new URL(href);
  if (productId) url.searchParams.set("product", productId);
  else url.searchParams.delete("product");
  return `${url.pathname}${url.search}${url.hash}`;
}

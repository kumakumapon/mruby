/* Build-only Wasm program. Walk the constants of the same initialized console
 * VM as run_ruby. No user source, method invocation or reflection gem needed. */
#include <mruby/class.h>
#include <mruby/proc.h>
#include <mruby/variable.h>
#include <stdio.h>
#include <stdlib.h>

struct scope {
  const struct scope *parent;
  struct RClass *klass;
  const char *path;
};

static int
list_method(mrb_state *mrb, mrb_sym id, mrb_method_t method, void *prefix)
{
  const char *name = mrb_sym_name(mrb, id);
  if (!MRB_METHOD_UNDEF_P(method) && MRB_METHOD_VISIBILITY(method) == MRB_METHOD_PUBLIC_FL &&
      strncmp(name, "__", 2) != 0) {
    printf("%s%s\n", (const char *)prefix, name);
  }
  return 0;
}

static int
list_constant(mrb_state *mrb, mrb_sym id, mrb_value value, void *data)
{
  const struct scope *parent = data;
  const char *name = mrb_sym_name(mrb, id);
  if (*name < 'A' || *name > 'Z') return 0;
  // Skip the recursive BasicObject::BasicObject alias.
  if (mrb_class_p(value) && *parent->path && mrb_class_ptr(value) == parent->klass) return 0;
  char path[256];
  int len = snprintf(path, sizeof(path), "%s%s%s", parent->path, *parent->path ? "::" : "", name);
  if (len < 0 || len + 2 > (int)sizeof(path)) abort();
  printf("%s\n", path);
  if (!mrb_class_p(value) && !mrb_module_p(value)) return 0;
  struct RClass *klass = mrb_class_ptr(value);
  path[len+1] = '\0';
  path[len] = '#';
  mrb_mt_foreach(mrb, klass, list_method, path);
  path[len] = '.';
  mrb_mt_foreach(mrb, mrb_singleton_class_ptr(mrb, value), list_method, path);
  path[len] = '\0';
  for (const struct scope *p = parent; p; p = p->parent) {
    if (klass == p->klass) return 0;
  }
  struct scope child = { parent, klass, path };
  mrb_iv_foreach(mrb, value, list_constant, &child);
  return 0;
}

/* Recheck the union of direct methods on both builds. A method moved to a
 * superclass or included module can still be available on the same receiver. */
static void
lookup(mrb_state *mrb, const char *key)
{
  const char *separator = strpbrk(key, "#.");
  if (!separator) return;
  mrb_value owner = mrb_obj_value(mrb->object_class);
  for (const char *p = key; p < separator;) {
    const char *end = p;
    while (end < separator && *end != ':') end++;
    mrb_sym id = mrb_intern_check(mrb, p, end - p);
    if (!id || !mrb_const_defined_at(mrb, owner, id)) return;
    owner = mrb_const_get(mrb, owner, id);
    if (!mrb_class_p(owner) && !mrb_module_p(owner)) return;
    if (end == separator) break;
    p = end + 2;
  }
  struct RClass *klass = *separator == '.' ? mrb_singleton_class_ptr(mrb, owner) : mrb_class_ptr(owner);
  mrb_sym id = mrb_intern_check_cstr(mrb, separator + 1);
  if (!id) return;
  mrb_method_t method = mrb_method_search_vm(mrb, &klass, id);
  if (!MRB_METHOD_UNDEF_P(method) && MRB_METHOD_VISIBILITY(method) == MRB_METHOD_PUBLIC_FL) {
    printf("%s\n", key);
  }
}

int
main(int argc, char **argv)
{
  mrb_state *mrb = mrb_open();
  if (MRB_OPEN_FAILURE(mrb)) return 1;
  install_console(mrb);
  if (argc == 1) {
    struct scope root = { NULL, mrb->object_class, "" };
    mrb_iv_foreach(mrb, mrb_obj_value(mrb->object_class), list_constant, &root);
  }
  else {
    for (int i = 1; i < argc; i++) lookup(mrb, argv[i]);
  }
  mrb_close(mrb);
  return 0;
}

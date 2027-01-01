/* Browser-owned UTF-8 data only. No libc file descriptors or host paths. */
enum { DATA_LIMIT = 65536 };

EM_JS(int, data_enabled, (void), {
  return Module.dataFile ? 1 : 0;
});

EM_JS(int, data_access, (const char *path, char *buf, int size, int op), {
  var value = Module.dataFile(UTF8ToString(path), op, HEAPU8.subarray(buf, buf + size));
  if (typeof value !== 'string') return value;
  return stringToUTF8(value, buf, size);
});

static mrb_value
data_read(mrb_state *mrb, mrb_value self)
{
  const char *path;
  mrb_get_args(mrb, "z", &path);
  mrb_value value = mrb_str_new(mrb, NULL, DATA_LIMIT + 1);
  int n = data_access(path, RSTRING_PTR(value), DATA_LIMIT + 1, 0);
  if (n == -1) return mrb_nil_value();
  if (n < 0) mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid VFS path");
  return mrb_str_resize(mrb, value, n);
}

static mrb_value
data_write(mrb_state *mrb, mrb_value self)
{
  const char *path, *text;
  mrb_int size;
  mrb_get_args(mrb, "zs", &path, &text, &size);
  if (size > DATA_LIMIT || data_access(path, (char *)text, (int)size, 1) < 0)
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid VFS path, data or quota exceeded");
  return mrb_int_value(mrb, size);
}

static mrb_value
data_delete(mrb_state *mrb, mrb_value self)
{
  const char *path;
  mrb_get_args(mrb, "z", &path);
  int result = data_access(path, NULL, 0, 2);
  if (result < 0) mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid VFS path");
  return mrb_bool_value(result);
}

static void
install_data(mrb_state *mrb)
{
  struct RClass *vfs = mrb_define_module(mrb, "VFS");
  mrb_define_module_function(mrb, vfs, "read", data_read, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, vfs, "write", data_write, MRB_ARGS_REQ(2));
  mrb_define_module_function(mrb, vfs, "delete", data_delete, MRB_ARGS_REQ(1));
}

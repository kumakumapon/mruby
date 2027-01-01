/* Browser-owned UTF-8 data only. No libc file descriptors or host paths. */
#include <mruby/array.h>

enum { DATA_LIMIT = 256 * 1024 };

EM_JS(int, data_enabled, (void), {
  return Module.dataFile ? 1 : 0;
});

EM_JS(int, data_access, (const char *path, char *buf, int size, int op), {
  var value = Module.dataFile(UTF8ToString(path), op, HEAPU8.subarray(buf, buf + size));
  if (typeof value !== 'string') return value;
  return size ? stringToUTF8(value, buf, size) : lengthBytesUTF8(value);
});

static mrb_value
data_read(mrb_state *mrb, mrb_value self)
{
  const char *path;
  mrb_get_args(mrb, "z", &path);
  int n = data_access(path, NULL, 0, 0);
  if (n == -1) return mrb_nil_value();
  if (n < 0) mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid VFS path");
  if (n > DATA_LIMIT) mrb_raise(mrb, E_ARGUMENT_ERROR, "file too large");
  mrb_value value = mrb_str_new(mrb, NULL, n + 1);
  data_access(path, RSTRING_PTR(value), n + 1, 0);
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

/* CSV fields are UTF-8 strings. Unquoted empty fields are nil. */
static mrb_value
csv_read(mrb_state *mrb, mrb_value self)
{
  mrb_value text = data_read(mrb, self);
  if (mrb_nil_p(text)) return text;
  const char *p = RSTRING_PTR(text), *end = p + RSTRING_LEN(text);
  mrb_value rows = mrb_ary_new(mrb);
  int arena = mrb_gc_arena_save(mrb);
  while (p < end) {
    mrb_value row = mrb_ary_new(mrb);
    mrb_ary_push(mrb, rows, row);
    if (*p != '\r' && *p != '\n') {
      for (;;) {
        mrb_value field = mrb_nil_value();
        if (p < end && *p == '"') {
          p++;
          field = mrb_str_new(mrb, NULL, 0);
          for (;;) {
            const char *start = p;
            while (p < end && *p != '"') p++;
            if (p == end) mrb_raise(mrb, E_ARGUMENT_ERROR, "unterminated CSV quote");
            mrb_str_cat(mrb, field, start, p - start);
            p++;
            if (p == end || *p != '"') break;
            mrb_str_cat_lit(mrb, field, "\"");
            p++;
          }
          if (p < end && *p != ',' && *p != '\r' && *p != '\n')
            mrb_raise(mrb, E_ARGUMENT_ERROR, "unexpected text after CSV quote");
        }
        else {
          const char *start = p;
          while (p < end && *p != ',' && *p != '\r' && *p != '\n') {
            if (*p == '"') mrb_raise(mrb, E_ARGUMENT_ERROR, "unexpected CSV quote");
            p++;
          }
          if (p != start) field = mrb_str_new(mrb, start, p - start);
        }
        mrb_ary_push(mrb, row, field);
        mrb_gc_arena_restore(mrb, arena);
        if (p == end || *p != ',') break;
        p++;
      }
    }
    if (p < end && *p == '\r') p++;
    if (p < end && *p == '\n') p++;
    mrb_gc_arena_restore(mrb, arena);
  }
  return rows;
}

static void
csv_append(mrb_state *mrb, mrb_value text, const char *s, mrb_int n)
{
  if (n > DATA_LIMIT - RSTRING_LEN(text)) mrb_raise(mrb, E_ARGUMENT_ERROR, "CSV too large");
  mrb_str_cat(mrb, text, s, n);
}

static mrb_value
csv_write(mrb_state *mrb, mrb_value self)
{
  const char *path;
  mrb_value rows;
  mrb_get_args(mrb, "zA", &path, &rows);
  mrb_value text = mrb_str_new(mrb, NULL, 0);
  for (mrb_int i = 0; i < RARRAY_LEN(rows); i++) {
    mrb_value row = mrb_ary_entry(rows, i);
    if (!mrb_array_p(row)) mrb_raise(mrb, E_ARGUMENT_ERROR, "expected CSV rows");
    for (mrb_int j = 0; j < RARRAY_LEN(row); j++) {
      if (j) csv_append(mrb, text, ",", 1);
      mrb_value field = mrb_ary_entry(row, j);
      if (mrb_nil_p(field)) {
        if (RARRAY_LEN(row) == 1) mrb_raise(mrb, E_ARGUMENT_ERROR, "ambiguous single nil CSV row");
        continue;
      }
      if (!mrb_string_p(field)) mrb_raise(mrb, E_ARGUMENT_ERROR, "expected CSV string or nil");
      csv_append(mrb, text, "\"", 1);
      const char *start = RSTRING_PTR(field), *end = start + RSTRING_LEN(field);
      for (const char *p = start; p < end; p++) {
        if (*p == '"') {
          csv_append(mrb, text, start, p - start + 1);
          start = p;
        }
      }
      csv_append(mrb, text, start, end - start);
      csv_append(mrb, text, "\"", 1);
    }
    csv_append(mrb, text, "\n", 1);
  }
  int size = RSTRING_LEN(text);
  if (data_access(path, RSTRING_PTR(text), size, 1) < 0)
    mrb_raise(mrb, E_ARGUMENT_ERROR, "invalid CSV path, data or quota exceeded");
  return mrb_int_value(mrb, size);
}

static void
install_data(mrb_state *mrb)
{
  struct RClass *vfs = mrb_define_module(mrb, "VFS");
  mrb_define_module_function(mrb, vfs, "read_csv", csv_read, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, vfs, "write_csv", csv_write, MRB_ARGS_REQ(2));
  mrb_define_module_function(mrb, vfs, "read", data_read, MRB_ARGS_REQ(1));
  mrb_define_module_function(mrb, vfs, "write", data_write, MRB_ARGS_REQ(2));
  mrb_define_module_function(mrb, vfs, "delete", data_delete, MRB_ARGS_REQ(1));
}

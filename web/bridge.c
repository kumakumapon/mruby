/* A single call owns the VM. No JS object or address escapes the worker. */
#include <emscripten.h>
#include <mruby.h>
#include <mruby/compile.h>
#include <mruby/string.h>
#include <string.h>

enum { MAX_FILES = 32 };
struct source_file {
  const char *path;
  const char *source;
  size_t length;
};

#ifdef WEB_DEBUG
EM_JS(void, snapshot_begin, (const char *path, int line), {
  Module.snapshot = {type: 'paused', file: UTF8ToString(path), line, locals: [], stack: []};
});
EM_JS(void, snapshot_local, (const char *name, const char *value), {
  Module.snapshot.locals.push({name: UTF8ToString(name), value: UTF8ToString(value)});
});
EM_JS(void, snapshot_frame, (const char *name, const char *path, int line), {
  Module.snapshot.stack.push({name: UTF8ToString(name), file: UTF8ToString(path), line});
});
EM_ASYNC_JS(int, snapshot_pause, (void), {
  return await Module.pause(Module.snapshot);
});
#include "debugger.h"
#include "terminal.h"
#include "graphics.h"
#endif

EM_JS(void, write_bytes, (const char *bytes, size_t length, int err), {
  Module.writeBytes(HEAPU8.subarray(bytes, bytes + length), err);
});

static const char *input;
static mrb_value
read_line(mrb_state *mrb, mrb_value self)
{
  if (!*input) return mrb_nil_value();
  const char *start = input;
  const char *end = strchr(start, '\n');
  input = end ? end + 1 : start + strlen(start);
  return mrb_str_new(mrb, start, input - start);
}

static mrb_value
write_string(mrb_state *mrb, mrb_value self)
{
  mrb_value text;
  mrb_bool err;
  mrb_get_args(mrb, "Sb", &text, &err);
  write_bytes(RSTRING_PTR(text), RSTRING_LEN(text), err);
  return mrb_nil_value();
}

/* Provide a console without exposing File, Process, Socket or a JS evaluator. */
static void
install_console(mrb_state *mrb)
{
  mrb_define_module_function(mrb, mrb->kernel_module, "gets", read_line, MRB_ARGS_NONE());
  mrb_define_module_function(mrb, mrb->kernel_module, "__web_write", write_string, MRB_ARGS_REQ(2));
  mrb_load_string(mrb,
    "module Kernel\n"
    "  module_function\n"
    "  def print(*args)\n"
    "    args.each { |arg| __web_write(arg.to_s, false) }; nil\n"
    "  end\n"
    "  def puts(*args)\n"
    "    print(\"\\n\") if args.empty?\n"
    "    args.each do |arg|\n"
    "      if arg.is_a?(Array)\n"
    "        arg.each { |item| puts(item) }\n"
    "      else\n"
    "        s = arg.to_s; print(s); print(\"\\n\") unless s.end_with?(\"\\n\")\n"
    "      end\n"
    "    end; nil\n"
    "  end\n"
    "  def p(*args)\n"
    "    args.each { |arg| puts(arg.inspect) }\n"
    "    args.length < 2 ? args[0] : args\n"
    "  end\n"
    "  def warn(*args)\n"
    "    args.each { |arg| s = arg.to_s; __web_write(s.end_with?(\"\\n\") ? s : s + \"\\n\", true) }; nil\n"
    "  end\n"
    "end\n");
}

EM_JS(void, syntax_error, (const char *path, int line, int column, const char *message), {
  Module.syntaxError(UTF8ToString(path), line, column, UTF8ToString(message));
});

/* Fresh contexts isolate top-level locals. The shared VM keeps definitions
 * made by the libraries available to later files. */
static int
load_source(mrb_state *mrb, const struct source_file *file, mrb_bool check)
{
  int arena = mrb_gc_arena_save(mrb);
  mrb_ccontext *ctx = mrb_ccontext_new(mrb);
  if (!ctx) return 1;
  ctx->capture_errors = TRUE;
  ctx->no_exec = check;
  mrb_ccontext_filename(mrb, ctx, file->path);
#ifdef WEB_DEBUG
  ctx->no_optimize = TRUE;
#endif
  struct mrb_parser_state *parser = mrb_parse_nstring(mrb, file->source, file->length, ctx);
  int failed = !parser || parser->nerr;
  if (parser && parser->nerr) {
    const struct mrb_parser_message *first = &parser->error_buffer[0];
    syntax_error(file->path, first->lineno, first->column, first->message ? first->message : "syntax error");
    mrb_parser_free(parser);
  }
  else if (parser) {
    mrb_load_exec(mrb, parser, ctx); /* consumes parser, even with no_exec */
  }
  mrb_ccontext_free(mrb, ctx);
  mrb_gc_arena_restore(mrb, arena);
  return failed || mrb->exc;
}

EMSCRIPTEN_KEEPALIVE int
run_ruby(int file_count, const char *paths, const char *sources, const char *stdin_text,
         const char *breakpoints, int check_only, int debug, int terminal)
{
  if (file_count < 1 || file_count > MAX_FILES) return 1;
  /* The worker supplies one NUL-terminated string per file in each buffer,
   * in load order, with main.rb last. The buffers live for the whole call. */
  struct source_file files[MAX_FILES];
  for (int i = 0; i < file_count; i++) {
    files[i].path = paths;
    files[i].source = sources;
    files[i].length = strlen(sources);
    paths += strlen(paths) + 1;
    sources += files[i].length + 1;
  }

  mrb_state *mrb = mrb_open();
  if (MRB_OPEN_FAILURE(mrb)) {
    if (mrb) mrb_close(mrb);
    return 1;
  }
  /* Collect a diagnostic for each invalid file before any user code runs. */
  int failed = 0;
  for (int i = 0; i < file_count && !mrb->exc; i++) {
    failed |= load_source(mrb, &files[i], TRUE);
  }
  if (!failed && !check_only) {
    input = stdin_text;
    install_console(mrb);
#ifdef WEB_DEBUG
    if (terminal) install_terminal(mrb);
    if (terminal == 2) install_graphics(mrb);
    if (debug) debug_setup(mrb, files, file_count, breakpoints);
#endif
    for (int i = 0; i < file_count && !mrb->exc && !failed; i++) {
      failed = load_source(mrb, &files[i], FALSE);
    }
#ifdef WEB_DEBUG
    mrb->code_fetch_hook = NULL;
#endif
  }
  if (mrb->exc) {
    mrb_print_error(mrb);
    failed = 1;
  }
  mrb_close(mrb);
  return failed;
}

/* A single call owns the VM. No JS object or address escapes the worker. */
#include <emscripten.h>
#include <mruby.h>
#include <mruby/compile.h>
#include <mruby/string.h>
#include <mruby/error.h>
#include <string.h>

#if defined(WEB_STUDY) || defined(WEB_DEBUG)
#include "vfs.h"
#endif
enum { MAX_FILES = 32 };
struct source_file {
  const char *path;
  const char *source;
  size_t length;
};

#ifdef WEB_DEBUG
#include <malloc.h>
EM_JS(void, snapshot_begin, (const char *path, int line, int reason), {
  Module.snapshot = {type: 'paused', file: UTF8ToString(path), line, reason, locals: [], stack: []};
  Module.levels = [Module.snapshot.locals];
});

EM_JS(void, snapshot_local, (int depth, const char *name, const char *value, int flags, uintptr_t ref), {
  const item = {name: UTF8ToString(name), value: UTF8ToString(value)};
  if (ref) {
    Module.references ??= new Map();
    const ids = Module.references;
    if (!ids.has(ref) && ids.size < 8192) ids.set(ref, ids.size + 1);
    item.ref = ids.get(ref);
  }
  if (flags & 1) item.partial = true;
  if (flags & 2) item.cycle = true;
  if (depth) {
    const parent = Module.levels[depth - 1].at(-1);
    Module.levels[depth] = parent.children || (parent.children = []);
  }
  Module.levels[depth].push(item);
});

EM_JS(void, snapshot_stats, (int allocated, int live, int state, int growth, unsigned collections), {
  Module.stats = Module.profiler.stats(HEAPU8.length, allocated, live, state, growth, collections);
});

EM_JS(void, profile_method, (int file, const char *name), {
  Module.profiler.enter(file, UTF8ToString(name));
});

EM_JS(void, snapshot_exception, (const char *message), {
  Module.snapshot.exception = UTF8ToString(message);
});

EM_JS(int, snapshot_accept, (void), {
  return Module.accept(Module.snapshot);
});

EM_JS(int, pause_requested, (int poll), {
  return Module.requested(poll);
});

EM_ASYNC_JS(int, debug_poll, (void), {
  return await Module.poll();
});

EM_JS(int, frame_ready, (void), {
  return Module.frameReady();
});

EM_JS(int, stop_on_exception, (void), {
  return Module.stopOnException;
});

EM_JS(void, snapshot_frame, (const char *name, const char *path, int line), {
  Module.snapshot.stack.push({name: UTF8ToString(name), file: UTF8ToString(path), line});
});
EM_ASYNC_JS(int, snapshot_pause, (void), {
  return await Module.pause(Module.snapshot);
});
EM_JS(int, trace_enabled, (void), {
  return Module.traceMode || 0;
});

EM_JS(int, trace_visit, (int depth, int bytes, unsigned collections), {
  return Module.visit(Module.snapshot, depth, bytes, collections);
});

EM_JS(double, trace_clock, (void), {
  return Module.elapsed();
});
#include "debugger.h"
#include "terminal.h"
#include "graphics.h"
#include "game_io.h"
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

/* Only comparison workers request a rendering of the last expression.
 * Never call user-defined inspect while running or debugging normally. */
EM_JS(int, comparing, (), { return typeof Module.comparison === 'function'; });
EM_JS(void, comparison, (int raised, const char *type, const char *data, int size), {
  Module.comparison(!!raised, UTF8ToString(type),
    data ? new TextDecoder().decode(HEAPU8.subarray(data, data + size)) : null);
});

static mrb_value
describe_result(mrb_state *mrb, void *data)
{
  mrb_value value = *(mrb_value*)data;
  return mrb_inspect(mrb, value);
}

static void
report_result(mrb_state *mrb, mrb_value result)
{
  struct RObject *exception = mrb->exc;
  if (exception) result = mrb_obj_value(exception);
  mrb->exc = NULL;
  mrb_bool failed;
  mrb_value text = mrb_protect_error(mrb, describe_result, &result, &failed);
  const char *type = mrb_obj_classname(mrb, result);
  if (failed || !mrb_string_p(text) || RSTRING_LEN(text) > 65536) {
    comparison(exception != NULL, type, NULL, 0);
  }
  else {
    comparison(exception != NULL, type, RSTRING_PTR(text), RSTRING_LEN(text));
  }
  mrb->exc = exception;
}

#ifdef WEB_STUDY
#include "coverage.h"
#endif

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
#elif defined(WEB_STUDY)
  if (coverage_count) ctx->no_optimize = TRUE;
#endif
  struct mrb_parser_state *parser = mrb_parse_nstring(mrb, file->source, file->length, ctx);
  int failed = !parser || parser->nerr;
  if (parser && parser->nerr) {
    const struct mrb_parser_message *first = &parser->error_buffer[0];
    syntax_error(file->path, first->lineno, first->column, first->message ? first->message : "syntax error");
    mrb_parser_free(parser);
  }
  else if (parser) {
    mrb_value result = mrb_load_exec(mrb, parser, ctx); /* consumes parser, even with no_exec */
#ifdef WEB_STUDY
    if (check && coverage_count && !mrb->exc && mrb_proc_p(result)) {
      cover_instructions(mrb, mrb_proc_ptr(result)->body.irep);
    }
#endif
    if (!check && comparing() && (mrb->exc || strcmp(file->path, "main.rb") == 0)) {
      mrb_gc_protect(mrb, mrb->exc ? mrb_obj_value(mrb->exc) : result);
      report_result(mrb, result);
    }
  }
  mrb_ccontext_free(mrb, ctx);
  mrb_gc_arena_restore(mrb, arena);
  return failed || mrb->exc;
}

#ifdef WEB_STUDY
#include "testing.h"
static const char *test_source;
#endif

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
#ifdef WEB_STUDY
  if (test_source) coverage_begin(mrb, files, file_count);
#endif
  /* Collect a diagnostic for each invalid file before any user code runs. */
  int failed = 0;
  for (int i = 0; i < file_count && !mrb->exc; i++) {
    failed |= load_source(mrb, &files[i], TRUE);
  }
#ifdef WEB_STUDY
  struct source_file suite = { "(tests)", test_source, test_source ? strlen(test_source) : 0 };
  if (test_source && !failed) failed = load_source(mrb, &suite, TRUE);
#endif
  if (!failed && !check_only) {
    input = stdin_text;
    install_console(mrb);
#if defined(WEB_STUDY) || defined(WEB_DEBUG)
    if (data_enabled()) install_data(mrb);
#endif
#ifdef WEB_STUDY
    if (test_source) {
      install_tests(mrb);
      mrb->code_fetch_hook = coverage_fetch;
    }
#endif
#ifdef WEB_DEBUG
    if (terminal) install_terminal(mrb);
    if (terminal == 2) {
      install_graphics(mrb);
      install_game_io(mrb);
    }
    if (debug) debug_setup(mrb, files, file_count, breakpoints);
#endif
    for (int i = 0; i < file_count && !mrb->exc && !failed; i++) {
      failed = load_source(mrb, &files[i], FALSE);
    }
#ifdef WEB_DEBUG
    if (debug) debug_stats(mrb);
    mrb->code_fetch_hook = NULL;
#endif
#ifdef WEB_STUDY
    if (test_source && !failed && !mrb->exc) failed = load_source(mrb, &suite, FALSE);
#endif
  }
  if (mrb->exc) {
    mrb_print_error(mrb);
    failed = 1;
  }
#ifdef WEB_STUDY
  if (test_source) coverage_end(mrb, !failed);
#endif
  mrb_close(mrb);
  return failed;
}

#ifdef WEB_STUDY
EMSCRIPTEN_KEEPALIVE int
run_tests(int count, const char *paths, const char *sources, const char *in, const char *tests)
{
  test_source = tests;
  int status = run_ruby(count, paths, sources, in, "", 0, 0, 0);
  test_source = NULL;
  return status;
}

#include "study.h"
#endif

#ifdef WEB_API_INDEX
#include "api_index.h"
#endif

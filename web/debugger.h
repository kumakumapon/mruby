/* Included by bridge.c in the debug build. Each worker owns one VM. */
#include <mruby/array.h>
#include <mruby/debug.h>
#include <mruby/hash.h>
#include <mruby/irep.h>
#include <mruby/opcode.h>
#include <mruby/proc.h>
#include <mruby/string.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { DBG_CONTINUE, DBG_STEP, DBG_NEXT };
enum { DBG_LOCALS = 48, DBG_FRAMES = 24, DBG_TEXT = 128 };

static struct {
  const struct source_file *files;
  int file_count;
  /* Each project file has its own bitmap of uint16_t line numbers. */
  unsigned char breaks[MAX_FILES][UINT16_MAX / 8 + 1];
  mrb_bool has_breaks;
  int mode, stop_depth;
  int last_file, last_line, last_depth;
  uint32_t last_pc;
} debugger;

/* Keep snapshots bounded even for binary strings, long identifiers and cycles.
 * No inspect/to_s calls: they could run user code inside the fetch hook. */
static void
debug_text(char *out, const char *s, size_t len, char prefix)
{
  size_t n = 0, i = 0;
  if (prefix) out[n++] = prefix;
  while (i < len && n + 6 < DBG_TEXT) {
    unsigned char c = s[i++];
    if (c == '\n' || c == '\r' || c == '\t' || c == '\0') {
      out[n++] = '\\';
      out[n++] = c == '\n' ? 'n' : c == '\r' ? 'r' : c == '\t' ? 't' : '0';
    }
    else {
      if (prefix == '"' && (c == '"' || c == '\\')) out[n++] = '\\';
      out[n++] = c;
    }
  }
  if (i < len) {
    while (i && ((unsigned char)s[i] & 0xc0) == 0x80) { i--; n--; }
    memcpy(out + n, "...", 3);
    n += 3;
  }
  if (prefix == '"') out[n++] = '"';
  out[n] = '\0';
}

static void
debug_symbol(mrb_state *mrb, mrb_sym sym, char *out, char prefix)
{
  mrb_int len;
  const char *s = mrb_sym_name_len(mrb, sym, &len);
  debug_text(out, s ? s : "?", s ? len : 1, prefix);
}

static const char *
debug_value(mrb_state *mrb, mrb_value v, char *out)
{
  if (mrb_nil_p(v)) return "nil";
  if (mrb_false_p(v)) return "false";
  if (mrb_true_p(v)) return "true";
  if (mrb_integer_p(v)) snprintf(out, DBG_TEXT, "%" MRB_PRId, mrb_integer(v));
#ifndef MRB_NO_FLOAT
  else if (mrb_float_p(v)) snprintf(out, DBG_TEXT, "%.15g", (double)mrb_float(v));
#endif
  else if (mrb_string_p(v)) debug_text(out, RSTRING_PTR(v), RSTRING_LEN(v), '"');
  else if (mrb_symbol_p(v)) debug_symbol(mrb, mrb_symbol(v), out, ':');
  else if (mrb_array_p(v)) snprintf(out, DBG_TEXT, "Array(%" MRB_PRId ")", (mrb_int)RARRAY_LEN(v));
  else if (mrb_hash_p(v)) snprintf(out, DBG_TEXT, "Hash(%" MRB_PRId ")", mrb_hash_size(mrb, v));
  else if (mrb_bigint_p(v)) return "<Integer>";
  else if (mrb_proc_p(v)) return "<Proc>";
  else if (mrb_range_p(v)) return "<Range>";
  else if (mrb_class_p(v)) return "<Class>";
  else return "<Object>";
  return out;
}

static void
debug_locals(mrb_state *mrb, const mrb_irep *irep, const mrb_value *regs)
{
  mrb_sym seen[DBG_LOCALS];
  int count = 0;
  const struct RProc *proc = mrb->c->ci->proc;
  int limit = irep->nlocals;
  for (int scope = 0; scope < DBG_FRAMES; scope++) {
    for (int i = 1; irep->lv && i < limit && i <= DBG_LOCALS; i++) {
      mrb_sym id = irep->lv[i - 1];
      if (!id) continue;
      int j = 0;
      while (j < count && seen[j] != id) j++;
      if (j < count) continue; /* shadowed in a block */
      char name[DBG_TEXT], value[DBG_TEXT];
      debug_symbol(mrb, id, name, 0);
      if (*name == '*' || *name == '&') continue;
      snapshot_local(name, debug_value(mrb, regs[i], value));
      seen[count++] = id;
      if (count == DBG_LOCALS) return;
    }
    if (!proc || MRB_PROC_LVAR_BOUNDARY_P(proc)) break;
    const struct REnv *env = MRB_PROC_ENV(proc);
    proc = proc->upper;
    if (!env || !env->stack || !proc || MRB_PROC_CFUNC_P(proc)) break;
    irep = proc->body.irep;
    if (!irep) break;
    regs = env->stack;
    limit = MRB_ENV_LEN(env) < irep->nlocals ? MRB_ENV_LEN(env) : irep->nlocals;
  }
}

/* Ignore Ruby frames belonging to the console and built-in gems. Resolve
 * paths to stable indices before another symbol lookup can reuse symbuf. */
static int
debug_file(const char *path)
{
  if (!strcmp(path, debugger.files[debugger.last_file].path)) return debugger.last_file;
  for (int i = 0; i < debugger.file_count; i++) {
    if (!strcmp(path, debugger.files[i].path)) return i;
  }
  return -1;
}

static void
debug_stack(mrb_state *mrb, int current_file, int line)
{
  const mrb_callinfo *top = mrb->c->ci;
  for (int i = 0; i < DBG_FRAMES && i <= top - mrb->c->cibase; i++) {
    const mrb_callinfo *ci = top - i;
    if (!ci->proc || MRB_PROC_CFUNC_P(ci->proc)) continue;
    const mrb_irep *irep = ci->proc->body.irep;
    int index = current_file;
    int32_t at = line;
    if (i) {
      /* In a caller the PC has advanced past the call instruction. */
      const char *file;
      if (!irep || !ci->pc || ci->pc <= irep->iseq ||
          !mrb_debug_get_position(mrb, irep, ci->pc - irep->iseq - 1, &at, &file)) continue;
      index = debug_file(file);
      if (index < 0) continue;
    }
    char name[DBG_TEXT];
    if (ci->mid) debug_symbol(mrb, ci->mid, name, 0);
    snapshot_frame(ci->mid ? name : ci == mrb->c->cibase ? "<main>" : "<block>",
                   debugger.files[index].path, at);
  }
}

static void
debug_fetch(mrb_state *mrb, const mrb_irep *irep, const mrb_code *pc, mrb_value *regs)
{
  /* OP_ENTER has not initialized this frame's locals yet. */
  if (*pc == OP_ENTER || *pc == OP_NOP || *pc == OP_STOP) return;
  int32_t line;
  const char *file;
  uint32_t offset = pc - irep->iseq;
  if (!mrb_debug_get_position(mrb, irep, offset, &line, &file) || line > UINT16_MAX) return;
  int index = debug_file(file);
  if (index < 0) return;

  int depth = (int)(mrb->c->ci - mrb->c->cibase);
  /* A backwards edge can revisit a one-line loop. Returning from a call
   * into the middle of its source line is not a second visit. */
  int same = index == debugger.last_file && depth == debugger.last_depth && line == debugger.last_line &&
             offset > debugger.last_pc;
  /* A compiler-generated return after a loop may inherit the last body's
   * line even when the condition was false. Don't break there on exit. */
  int exit_jump = index == debugger.last_file && depth == debugger.last_depth && offset > debugger.last_pc &&
                  (*pc == OP_RETNIL || *pc == OP_RETURN);
  if ((depth < debugger.last_depth || exit_jump) && offset &&
      mrb_debug_get_line(mrb, irep, offset - 1) == line) same = 1;
  debugger.last_file = index;
  debugger.last_line = line;
  debugger.last_depth = depth;
  debugger.last_pc = offset;
  if (same) return;
  if (debugger.mode == DBG_NEXT && depth > debugger.stop_depth) return;
  if (debugger.mode == DBG_CONTINUE && !(debugger.breaks[index][line / 8] & (1u << (line % 8)))) return;

  debugger.stop_depth = depth;
  snapshot_begin(debugger.files[index].path, line);
  debug_locals(mrb, irep, regs);
  debug_stack(mrb, index, line);
  debugger.mode = snapshot_pause();
  if (debugger.mode == DBG_CONTINUE && !debugger.has_breaks) mrb->code_fetch_hook = NULL;
}

static void
debug_setup(mrb_state *mrb, const struct source_file *files, int file_count, const char *breakpoints)
{
  memset(&debugger, 0, sizeof(debugger));
  debugger.files = files;
  debugger.file_count = file_count;
  debugger.mode = DBG_STEP;
  /* The worker serializes the immutable project indices as file:line. */
  const char *p = breakpoints;
  while (p && *p) {
    char *end;
    long index = strtol(p, &end, 10);
    if (end != p && *end == ':' && index >= 0 && index < file_count) {
      long line = strtol(end + 1, &end, 10);
      if (line > 0 && line <= UINT16_MAX && (!*end || *end == ',')) {
        debugger.breaks[index][line / 8] |= 1u << (line % 8);
        debugger.has_breaks = TRUE;
        debugger.mode = DBG_CONTINUE;
      }
    }
    p = strchr(end, ',');
    if (p) p++;
  }
  mrb->code_fetch_hook = debug_fetch;
}

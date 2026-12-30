# The browser supplies console I/O. Do not expose the host file system,
# sockets or command-line programs to a playground session.
MRuby::CrossBuild.new('web') do |conf|
  conf.toolchain :emscripten
  conf.ports :posix
  conf.defines << 'MRB_GC_STATS' << 'MRB_USE_DEBUG_HOOK' << 'MRB_UTF8_STRING'
  conf.gembox 'default-no-stdio'
  conf.gembox 'stdlib-ext'
  conf.gem core: 'mruby-compiler'
  conf.gem core: 'mruby-bin-config'
end

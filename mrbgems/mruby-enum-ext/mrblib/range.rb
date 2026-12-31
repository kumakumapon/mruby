class Range
  ##
  # call-seq:
  #   range.count                 -> int or Float::INFINITY
  #   range.count(obj)            -> int
  #   range.count {|element| ... } -> int
  #
  # Returns the number of elements, of those equal to `obj`, or of those the
  # block answers true for.
  #
  # The elements are not walked where the ends alone tell their number: a
  # range of integers, and one without a begin or an end, whose walk would
  # not end. In a build without Float there is no Infinity to answer for the
  # latter, and it is walked.
  #
  #    (1..10).count                 #=> 10
  #    (1..).count                   #=> Infinity
  #    (1..10).count {|x| x.even? }  #=> 5
  #
  def count(v = Enumerable::NONE, &block)
    return super if block || !Enumerable::NONE.equal?(v)

    first = self.begin
    last = self.end
    if Integer === first && Integer === last
      return 0 if last < first
      return exclude_end? ? last - first : last - first + 1
    end
    if Object.const_defined?(:Float)
      return Float::INFINITY if first.nil? || last.nil?
      return last < 0 ? 0 : last if Integer === first && Float === last && last.infinite?
    end
    super
  end
end

require "yaml"
require "json"
require "date"
doc = YAML.safe_load(File.read(ARGV[0]), permitted_classes: [Date, Time])
answers = JSON.parse(File.read(ARGV[1]))
$doc = doc

def follow(node)
  node = node["$ref"].delete_prefix("#/").split("/").reduce($doc) { |n, k| n[k] }.merge(node.reject { |k, _| k == "$ref" }) while node.is_a?(Hash) && node["$ref"]
  node
end

def type_ok?(value, type)
  case type
  when "object" then value.is_a?(Hash)
  when "array" then value.is_a?(Array)
  when "string" then value.is_a?(String)
  when "integer" then value.is_a?(Integer)
  when "number" then value.is_a?(Numeric)
  when "boolean" then value == true || value == false
  when "null" then value.nil?
  end
end

def check(value, schema, path, errors, extras)
  schema = follow(schema)
  if schema["anyOf"]
    tries = schema["anyOf"].map { |s| e = []; check(value, s, path, e, []); e }
    errors.concat(tries.min_by(&:size)) unless tries.any?(&:empty?)
    return
  end
  if schema["type"] && !Array(schema["type"]).any? { |t| type_ok?(value, t) }
    errors << "#{path}: #{value.inspect[0, 60]} is not #{schema['type']}"
    return
  end
  errors << "#{path}: #{value.inspect} is not #{schema['const'].inspect}" if schema.key?("const") && value != schema["const"]
  errors << "#{path}: #{value.inspect} not one of #{schema['enum']}" if schema["enum"] && !schema["enum"].include?(value)
  errors << "#{path}: #{value} below #{schema['minimum']}" if schema["minimum"] && value.is_a?(Numeric) && value < schema["minimum"]
  errors << "#{path}: #{value.inspect} does not match #{schema['pattern']}" if schema["pattern"] && value.is_a?(String) && value !~ Regexp.new(schema["pattern"])
  case value
  when Hash
    (schema["required"] || []).each { |k| errors << "#{path}.#{k}: required, missing" unless value.key?(k) }
    errors << "#{path}: more than #{schema['maxProperties']} keys" if schema["maxProperties"] && value.size > schema["maxProperties"]
    props = schema["properties"] || {}
    value.each do |k, v|
      if props[k] then check(v, props[k], "#{path}.#{k}", errors, extras)
      elsif schema["additionalProperties"].is_a?(Hash) then check(v, schema["additionalProperties"], "#{path}.#{k}", errors, extras)
      elsif schema["properties"] then extras << "#{path.gsub(/\[\d+\]/, '[]')}.#{k}"
      end
    end
  when Array
    errors << "#{path}: more than #{schema['maxItems']} items" if schema["maxItems"] && value.size > schema["maxItems"]
    errors << "#{path}: fewer than #{schema['minItems']} items" if schema["minItems"] && value.size < schema["minItems"]
    value.each_with_index { |v, i| check(v, schema["items"], "#{path}[#{i}]", errors, extras) } if schema["items"]
  end
end

ops = {}
doc["paths"].each_value { |item| item.each { |m, op| ops[op["operationId"]] = op if op.is_a?(Hash) && op["operationId"] } }
bad = 0
extras = []
seen = {}
answers.each do |a|
  op = ops[a["op"]] or (puts "unknown operation #{a['op']}"; bad += 1; next)
  seen[a["op"]] = true
  errors = []
  errors << "status #{a['status']}, expected #{a['expected']}: #{a['body'].inspect[0, 200]}" if a["status"] != a["expected"]
  response = op["responses"][a["status"].to_s] || op["responses"]["default"]
  if response.nil?
    errors << "status #{a['status']} is not in the contract for this operation"
  else
    schema = follow(response).dig("content", "application/json", "schema")
    check(a["body"], schema, "body", errors, extras) if schema
  end
  next if errors.empty?
  bad += 1
  puts "#{a['op']} (#{a['request']})"
  errors.first(6).each { |e| puts "    #{e}" }
end
puts "operations in the contract: #{ops.size}, exercised: #{seen.size}; answers checked: #{answers.size}; answers that differ: #{bad}"
puts "not exercised: #{ops.keys - seen.keys}" unless (ops.keys - seen.keys).empty?
puts "fields sent that the contract does not list: #{extras.uniq.sort}"
exit(bad.zero? && (ops.keys - seen.keys).empty? && extras.empty? ? 0 : 1)
